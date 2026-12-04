import unittest
from unittest.mock import patch
from npc_inference import handle_npc


class WitnessInterviews(unittest.TestCase):
    def ask(self, question, facts, answer=None):
        with patch('npc_inference.infer', return_value=answer):
            return handle_npc({'mode':'talk','role':'Civilian','facts':facts,'question':question})

    def test_neither_a_sound_nor_a_warning_identifies_the_thrower(self):
        for sense in ('heard','told'):
            fact={'id':3,'kind':'noise','text':'I heard a thud.','sense':sense}
            for decision in (None,{'answer':'3'}):
                self.assertEqual(self.ask('Was it Kyle?',[fact],decision)['reply'],"I couldn't identify who did it.")

    def test_a_release_does_not_confirm_a_collision(self):
        release={'id':1,'kind':'release','text':'I saw an officer get thrown.','sense':'saw'}
        result=self.ask('Did they collide?',[release])
        self.assertNotIn('saw an officer get thrown',result['reply'])

    def test_observation_selected_by_model_is_spoken(self):
        facts=[{'id':i,'kind':'grab','sense':'saw','text':line} for i,line in [(4,'I saw an officer get grabbed.'),(6,'I saw a fight.')]]
        result=self.ask('What happened?',facts,{'answer':'4'})
        self.assertEqual(result,{'reply':facts[0]['text'],'source':'model'})

    def test_resident_reports_live_routine_and_yields_to_immediate_danger(self):
        req={'role':'Civilian','mode':'talk','question':'Who are you meeting?','facts':[],
             'action':'','routine':'meet_arrived','friend':'Bystander 5'}
        self.assertEqual(handle_npc(req),{'reply':"I'm at our meeting spot, waiting for Bystander 5.",'source':'activity'})
        req.update(question='What are you doing?',action='flee')
        self.assertIn('distance',handle_npc(req)['reply'])

    def test_social_and_offline_responses(self):
        self.assertEqual(self.ask('Hi',[],{'reply':'Hey there.'})['reply'],'Hey there.')
        self.assertEqual(self.ask('Thanks',[])['reply'],"You're welcome.")

    def test_radio_question_uses_the_officers_message_even_after_a_civilian_warning(self):
        radio={'id':3,'kind':'radio','sense':'told','text':'Officer 1 radioed me about trouble nearby.'}
        warning={'id':4,'kind':'warning','sense':'told','text':'Bystander 8 warned me there was danger nearby.'}
        self.assertEqual(self.ask('Who radioed you?',[radio,warning])['reply'],radio['text'])
        self.assertEqual(self.ask('Who warned you?',[radio,warning])['reply'],warning['text'])
        self.assertEqual(self.ask('Who radioed you?',[warning])['reply'],"I haven't received a radio call.")

    def test_a_radio_call_cannot_become_a_face_to_face_memory(self):
        radio={'id':3,'kind':'radio','sense':'told','text':'Officer 1 radioed me about trouble nearby.'}
        face={'id':4,'kind':'face','sense':'told','text':'Officer 2 warned me face to face.'}
        self.assertEqual(self.ask('Who warned you in person?',[radio])['reply'],"Nobody has warned me face to face.")
        self.assertEqual(self.ask('Who spoke to you?',[face,radio])['reply'],face['text'])


if __name__=='__main__':
    unittest.main()
