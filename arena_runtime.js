  const arenaControl = options.arenaControl ? new Int32Array(options.arenaControl) : null;
  const arenaNames = new Set((options.content?.peds || []).map(p => p.model));
  const arenaRoster = ARENA_ROSTER.map(hero => ({...hero,hash:modelHash(hero.model)}));
  const views = ['auto','batman','superman','wonderwoman','jackedkyle','free'];
  // Bit 3 is the police team flag in existing saved matchup selections.
  const fighterBits={batman:1,superman:2,wonderwoman:4,jackedkyle:16};
  function readFreeCamera(){
    if(arenaControl.length<13)return {};
    return {keys:Atomics.load(arenaControl,8),dx:Atomics.exchange(arenaControl,9,0),dy:Atomics.exchange(arenaControl,10,0),
      zoom:Atomics.exchange(arenaControl,11,0),reset:!!Atomics.exchange(arenaControl,12,0)};
  }
  let arenaEpoch=0, nextWitnessUpdate=0;
  const reportArena = event => self.postMessage({arenaEvent:{...event,round:arenaEpoch}});
  let arenaRound = null;
  function arenaLabTick() {
    if (!arenaControl || !source || !ptr()) return;
    try {
      const command = Atomics.exchange(arenaControl,0,0);
      if (command === -1) {
        if(arenaRound && !['idle','done','cleanup_failed'].includes(arenaRound.state))arenaRound.stop();
        else if(!arenaRound || arenaRound.state==='done')reportArena({type:'done',errors:[]});
        return;
      }
      if (command > 0 && (!arenaRound || arenaRound.state === 'done')) {
        arenaEpoch++; nextWitnessUpdate=0;
        if(arenaControl.length>=8)Atomics.store(arenaControl,7,0);
        if(arenaControl.length>=6)Atomics.store(arenaControl,4,0);
        const manhunt=command>=128 && command<=133;
        const roster = manhunt?[]:arenaRoster.filter(hero => command & fighterBits[hero.key]);
        if (roster.some(h => !arenaNames.has(h.model))) throw Error('Selected models were not mounted');
        const api = createNativeAdapter(factory,engine,descriptors,reportArena,ARENA_RESIDENT_MODELS);
        const patrol=(command & 8)?['s_m_y_cop_01','s_f_y_cop_01','s_m_y_hwaycop_01',
          's_f_y_sheriff_01','s_m_y_sheriff_01','s_f_y_ranger_01'].map(modelHash).filter(hash=>api.pedModelAvailable(hash)):null;
        arenaRound = manhunt?new ArenaManhunt(api,reportArena,command-128):new ArenaController(api,roster,reportArena,patrol,arenaRound?.center,
          command===56?modelHash('s_m_y_swat_01'):null,command===64,command===279);
        arenaRound.readFreeCamera=readFreeCamera;
        arenaRound.start(performance.now());
      }
      if(arenaRound?.state==='manhunt'){
        arenaRound.tick(performance.now());
        return;
      }
      if (arenaRound && ['loading','daily','fighting','aftermath'].includes(arenaRound.state)) {
        arenaRound.setView(views[Atomics.load(arenaControl,1)] || 'auto', [12,20,0][Atomics.load(arenaControl,2)] ?? 12);
        if(arenaRound.dailyLife && arenaControl.length>=7)arenaRound.resident=Atomics.load(arenaControl,6);
        if(arenaControl.length>=8)arenaRound.faceId=Atomics.load(arenaControl,7);
        arenaRound.tick(performance.now());
        if(arenaControl.length>3 && ['daily','fighting','aftermath'].includes(arenaRound.state)){
          const now=performance.now();
          if(arenaControl.length>=6 && now>=nextWitnessUpdate){
            nextWitnessUpdate=now+120;
            const ticket=Atomics.exchange(arenaControl,4,0);
            arenaRound.scene.tickWitnesses(arenaRound.state==='fighting',ticket?{ticket,index:Atomics.load(arenaControl,5)}:null);
          }
          arenaRound.api.lighting.setNatural(Atomics.load(arenaControl,3)===1);
        }
      }
    } catch (error) {
      try { arenaRound?.stop(); } catch (cleanupError) { reportArena({type:'error',message:cleanupError.message}); }
      reportArena({type:'error',message:error.message});
    }
  }
