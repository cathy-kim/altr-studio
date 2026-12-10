import { expect, test, vi } from 'vitest';
import { planRequests, readSession, rememberRun, writeSession } from './project-runs.ts';

test('도구별 요청을 분리하고 연결 장면·결과·차단 목록을 해당 프로젝트에 남긴다', () => {
  const storage = new Map<string,string>();
  vi.stubGlobal('localStorage',{ getItem:(k:string) => storage.get(k), setItem:(k:string,v:string) => storage.set(k,v) });
  try {
    const prompt = '/장면 밤의 숲 /번역 일본어', commands = ['/장면','/번역'];
    expect(planRequests(prompt,commands,[])).toEqual(['/장면 밤의 숲','/번역 일본어']);
    writeSession('forest',{ history:[],disabled:['/번역'] });
    expect(() => planRequests(prompt,commands,readSession('forest').disabled)).toThrow('꺼진');
    rememberRun('forest',{runId:'one',goal:prompt,steps:[],estimateTotalKrw:0},'완료한 문장','scene-a','완료');
    expect(readSession('forest').history).toEqual([{id:'one',goal:prompt,result:'완료한 문장',scene:'scene-a',status:'완료'}]);
    expect(readSession('other')).toEqual({history:[],disabled:[]});
  } finally { vi.unstubAllGlobals(); }
});
