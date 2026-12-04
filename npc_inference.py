"""Local witness dialogue and behavior choices for the arena."""
import http.client
import json
import re
import threading
import time

MODEL = 'qwen2.5:0.5b'
# Reserve a dialogue slot even while a behavior decision is in flight.
_slots = {'choice': threading.BoundedSemaphore(1), 'talk': threading.BoundedSemaphore(1)}
_actions = {'flee', 'warn', 'watch', 'stay on task'}
_action_lines = {
    'flee': "I'm trying to put some distance between me and the trouble.",
    'warn': "I wanted the people near me to know there was danger.",
    'watch': "I'm keeping an eye on what's happening.",
    'reposition': "I'm moving to a new position with the squad.",
    'alert squad': "I'm letting the squad know there's trouble nearby.",
    'meeting witness': "I'm turning to speak with someone nearby.",
    'speaking': "I'm warning someone here about the trouble.",
    'listening': "I'm listening to a warning.",
    'stay on task': "I'm staying on my assignment.",
    '': "I'm taking a moment to get my bearings."
}
_routine_lines = {
    'work_travel':"I'm heading to my shift checking deliveries.",
    'work_arrived':"I made it to the delivery site. I'm getting ready for my shift.",
    'work_active':"I'm checking the deliveries against my clipboard.",
    'shop_travel':"I'm on my way to the fruit stand to pick out some produce.",
    'shop_arrived':"I just got to the fruit stand.",
    'shop_active':"I'm looking over the fruit to decide what to buy.",
    'meet_travel':"I'm heading over to meet {friend}.",
    'meet_arrived':"I'm at our meeting spot, waiting for {friend}.",
    'meet_active':"I'm catching up with {friend}."
}
_choice_cache = {}
_interviewing = threading.Event()


_warm_lock = threading.Lock()
_last_warm = -60.0
_warming = threading.Event()
_runtime = {'num_gpu':0,'num_thread':3,'num_ctx':1536}


def warm_model():
    """Load the weights while the game is streaming its city."""
    global _last_warm
    with _warm_lock:
        if _warming.is_set() or time.monotonic()-_last_warm<30:
            return
        _last_warm=time.monotonic()
        _warming.set()
    def run():
        conn=http.client.HTTPConnection('127.0.0.1',11434,timeout=100)
        try:
            body=json.dumps({'model':MODEL,'stream':False,'messages':[],'keep_alive':'10m','options':_runtime})
            conn.request('POST','/api/chat',body,{'Content-Type':'application/json'})
            conn.getresponse().read(8192)
        except (OSError,http.client.HTTPException):
            pass
        finally:
            conn.close()
            _warming.clear()
    threading.Thread(target=run,daemon=True).start()


def infer(mode, system, payload, fields):
    properties = {name:({'type':'string','maxLength':140} if choices is None else {'type':'string','enum':choices})
                  for name, choices in fields.items()}
    schema = {'type':'object','properties':properties,'required':list(fields),'additionalProperties':False}
    if _warming.is_set() or (mode=='choice' and _interviewing.is_set()) or not _slots[mode].acquire(blocking=False):
        return None
    if mode=='talk': _interviewing.set()
    conn = http.client.HTTPConnection('127.0.0.1', 11434, timeout=4 if mode == 'choice' else 8)
    try:
        data = {'model': MODEL, 'stream': False, 'format': schema, 'keep_alive': '10m',
                'options': {**_runtime, 'temperature': 0, 'num_predict': 60},
                'messages': [{'role': 'system', 'content': system}, {'role': 'user', 'content': json.dumps(payload)}]}
        conn.request('POST', '/api/chat', json.dumps(data), {'Content-Type': 'application/json'})
        response = conn.getresponse()
        if response.status != 200:
            return None
        result = json.loads(json.loads(response.read(32768))['message']['content'])
        if isinstance(result, dict) and all(
                isinstance(result.get(k),str) and (result[k] in v if v is not None else 0<len(result[k].strip())<=140)
                for k,v in fields.items()):
            return result
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        pass
    finally:
        conn.close()
        if mode=='talk': _interviewing.clear()
        _slots[mode].release()
    warm_model()
    return None


def handle_npc(req):
    if not isinstance(req, dict) or req.get('role') not in ('Civilian', 'Officer'):
        raise ValueError('invalid witness')
    role = req['role']
    if req.get('mode')=='routine':
        options=req.get('options')
        visits={'work','shop','meet'}
        if role!='Civilian' or req.get('finished') not in visits or not isinstance(req.get('hour'),int) or not 0<=req['hour']<24:
            raise ValueError('invalid routine')
        if not isinstance(options,list) or not 1<=len(options)<=3 or any(v not in visits for v in options):
            raise ValueError('invalid routine options')
        result=infer('choice','Pick the next shared errand for two game neighbors. Work is a delivery shift, shop is a fruit stand, meet means catching up with each other. Consider time of day and what they just finished.',
                     {'finished':req['finished'],'hour':req['hour'],'options':options},{'next':options})
        return {'index':options.index(result['next']) if result else -1,'source':'model' if result else 'schedule'}
    if req.get('mode') == 'choice':
        options = req.get('options')
        distance = req.get('distance')
        if not isinstance(options,list) or not 1 <= len(options) <= 3 or not all(isinstance(v,str) and v in _actions for v in options):
            raise ValueError('invalid choices')
        if not isinstance(distance,int) or not 0 <= distance <= 90 or not isinstance(req.get('observation'),str):
            raise ValueError('invalid observation')
        band = 'near' if distance<14 else 'midrange' if distance<29 else 'distant'
        observation=req['observation'][:180]
        key=(role,band,observation,tuple(options))
        choice=_choice_cache.get(key)
        if choice is None:
            result=infer('choice','Choose the next action for this game NPC given their own observation and distance to danger.',
                         [role,band,observation],{'action':options})
            if result:
                choice=result['action']
                if len(_choice_cache)>=256: _choice_cache.clear()
                _choice_cache[key]=choice
        return {'index':options.index(choice) if choice else -1, 'source':'model' if choice else 'reflex'}
    question = req.get('question')
    if req.get('mode') != 'talk' or not isinstance(question,str) or not 1 <= len(question.strip()) <= 240:
        raise ValueError('invalid question')
    facts = req.get('facts')
    if not isinstance(facts,list) or len(facts)>16:
        raise ValueError('invalid memories')
    for f in facts:
        if (not isinstance(f,dict) or not isinstance(f.get('id'),int) or f.get('sense') not in ('saw','heard','told')
                or not isinstance(f.get('text'),str) or len(f['text'])>180):
            raise ValueError('invalid memory')
    # Preserve the latest occurrence of each distinct memory for interviews.
    facts = list({f['text']:f for f in facts}.values())
    by_id = {str(f['id']):f for f in facts}
    previous = req.get('previous')
    if not isinstance(previous, str): previous = ''
    q=question.strip().lower()
    if re.search(r'\bwho (?:warned|alerted|radioed|told|called|spoke to)\b|\bwhere did you hear (?:that|about)',q):
        reports=[f for f in facts if f['sense']=='told']
        if 'face to face' in q or 'in person' in q or 'spoke to' in q:
            reports=[f for f in reports if f.get('kind')=='face']
            if not reports: return {'reply':"Nobody has warned me face to face.",'source':'memory'}
        elif 'radio' in q:
            reports=[f for f in reports if f.get('kind')=='radio']
            if not reports: return {'reply':"I haven't received a radio call.",'source':'memory'}
        return {'reply':reports[-1]['text'] if reports else "I haven't received a warning from anyone.",'source':'memory'}
    activity=_action_lines.get(req.get('action')) if req.get('action') else None
    routine=_routine_lines.get(req.get('routine')) if role=='Civilian' else None
    friend=req.get('friend')
    if routine:
        routine=routine.format(friend=friend if isinstance(friend,str) and re.fullmatch(r'Bystander [0-9]{1,2}',friend) else 'my friend')
    if re.search(r"\b(what are you (?:up to|doing)|where (?:are you|you) (?:going|heading|headed|off to|working|shopping)|who (?:are you|you) (?:meeting|waiting|talking)|what(?:'s| is) your (?:plan|job)|are you (?:working|shopping|meeting)|what are you (?:buying|looking for)|why are you (?:here|running|waiting))\b",q):
        return {'reply':activity or routine or _action_lines[''],'source':'activity'}
    social = re.fullmatch(r"(?:hi|hello|hey|goodbye|bye|thanks(?: a lot)?|thank you|how are you(?: doing| feeling| holding up)?|are you (?:ok|okay|alright|scared)|can (?:i|we) (?:talk|ask you something))[?!. ,]*", question.strip(), re.I)
    if social:
        mood=activity or routine or _action_lines['']
        social_result=infer('talk','Reply directly to this greeting, goodbye, thanks, or welfare check as the game character. One short first-person line. You may express feelings or acknowledge the player. Your own current activity is supplied. Keep people, identities, injuries, locations, and accounts of events out of small talk.',
                            {'role':role,'activity':mood,'question':question}, {'reply':None})
        if social_result:
            return {'reply':social_result['reply'].strip(),'source':'model'}
        if re.match(r'how|are you',question,re.I): line=mood
        elif re.match(r'bye|goodbye',question,re.I): line='Take care.'
        elif re.match(r'thank',question,re.I): line="You're welcome."
        else: line="Hey. What's on your mind?"
        return {'reply':line,'source':'fallback'}
    # The model may choose factual clauses only from this character's own observations.
    q = question.lower()
    if re.search(r'\b(who|kyle|superman|batman|wonder woman|name)\b',q): intent='identity'
    elif re.search(r'\b(hear|heard|sound|noise)\b',q): intent='sound'
    elif re.search(r'\b(why|doing|feel|feeling|okay|alright|scared)\b',q): intent='action'
    elif re.search(r'\b(see|saw|watch|witness)\b',q): intent='sight'
    elif re.search(r'\b(happen\w*|fight|throw|threw|impact|crash|remember)\b',q): intent='event'
    elif re.fullmatch(r'(hi|hey|hello)[.! ?]*',q.strip()): intent='greeting'
    else: intent='open'
    candidates = facts
    if intent in ('sound','sight','identity'):
        sense = 'heard' if intent=='sound' else 'saw'
        candidates=[f for f in facts if f['sense']==sense]
    if intent=='identity':
        candidates=[f for f in candidates if f.get('kind') in ('grab','release','landing','roof')]
    if intent=='event':
        for pattern,kinds in [(r'\b(throw|threw|toss)\w*',{'release'}),(r'\b(grab|lift)\w*',{'grab'}),
                              (r'\b(patrol car|cruiser|car roof)\b',{'roof'}),(r'\b(collide|collision)\w*',{'impact'})]:
            if re.search(pattern,q):
                candidates=[f for f in candidates if f.get('kind') in kinds]
                break
    choices = {str(f['id']):f['text'] for f in candidates}
    extra = ['unknown','action'] if intent=='open' else ['unknown']
    result = infer('talk','Answer as one game witness. Choose the memory that answers the question, or unknown if you cannot tell. For a follow-up consider the last reply.',
                   {'q':question,'previous':previous[-240:],'memories':choices},
                   {'answer':[*choices,*extra]})
    key=result['answer'] if result else None
    if intent=='open':
        intent='action' if key=='action' else 'event' if key in choices else 'unknown'
    chosen=by_id.get(key)
    if chosen not in candidates:
        chosen=candidates[-1] if candidates else None
    if intent=='greeting': line="Hey. What did you want to ask me?"
    elif intent=='action': line=activity or routine or _action_lines['']
    elif intent=='unknown': line="I can tell you what I noticed here. What do you want to know about the fight?"
    elif intent=='identity': line=("I don't know his name. "+chosen['text']) if chosen else "I couldn't identify who did it."
    elif chosen: line=chosen['text']
    elif intent=='sound': line="I don't recall hearing that."
    elif intent=='sight': line="I didn't see that happen."
    else: line="I didn't catch what happened."
    return {'reply':line, 'source':'model' if result else 'fallback'}
