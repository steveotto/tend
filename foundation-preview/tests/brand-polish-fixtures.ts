import assert from 'node:assert/strict';
import { createEmptyPreviewData, createSamplePreviewData, createPreviewEnvelope, parsePreviewBackup } from '../src/domain/preview-state.ts';
import { createRhythmDraft, saveRhythmDraft } from '../src/domain/rhythm-editor.ts';
import { addCalendarDays } from '../src/domain/rhythm-occurrences.ts';
const date = '2026-12-09';
export function brandPolishFixture(state: 'empty' | 'populated', size: 'small' | 'medium' | 'large') {
    const data = state === 'empty' ? createEmptyPreviewData() : createSamplePreviewData();
    data.textSize = size;
    if(state === 'populated') {
      data.personSparks=[{id:'polish-spark',ownerId:data.people[0]!.id,title:'Plan a movie night',description:'Pick a film together.',sharedWith:[],alsoLogConnection:true,archived:false,completed:false,completionHistory:[]}];
      data.prayerRequests=[{id:'polish-prayer',personId:data.people[0]!.id,title:'A peaceful week',status:'active',schedule:{frequency:'daily'},timeOfDay:'anytime',createdAt:'2026-12-01T12:00:00.000Z',updatedAt:'2026-12-01T12:00:00.000Z',prayerLogs:[]}];
      for (let i=0;i<4;i++) {
        const id=`user-rhythm-90000000-0000-4000-8000-00000000000${i+1}`;
        const health=i===3;
        const result=saveRhythmDraft(data.savedRhythms,{...createRhythmDraft([health?'health':'faith']),title:['Daily prayer','Read scripture','Quiet reflection','Strength training'][i]!,timeLabel:'Morning',personIds:data.people.slice(0,i===0?1:i===1?2:0).map(person=>person.id),primaryFoundationId:health?'health-strength':'faith-scripture',...(health ? {healthLogCapability:'workout' as const} : {})},id,'create',{currentDate:addCalendarDays(date,-20),deviceTimeZone:'America/New_York'});
        assert.ok(result.savedRhythms,JSON.stringify(result.errors));data.savedRhythms=result.savedRhythms;
        for(let day=1;day<=14;day++) if(i===0||i===3||i===1&&day%2===0) data.datedRhythmCompletions.push({id:`completion-${i}-${day}`,rhythmId:id,effectiveDate:addCalendarDays(date,-day),localTime:'09:00',timeZone:'America/New_York',completedAt:`${addCalendarDays(date,-day)}T14:00:00.000Z`,recordedAt:`${addCalendarDays(date,-day)}T14:00:00.000Z`});
      }
      const tendedId='user-rhythm-90000000-0000-4000-8000-000000000005';
      const tended=saveRhythmDraft(data.savedRhythms,{...createRhythmDraft(['faith']),title:'Daily connection — share our day and plan tomorrow together',timeLabel:'Evening',primaryFoundationId:'faith-scripture'},tendedId,'create',{currentDate:addCalendarDays(date,-20),deviceTimeZone:'America/New_York'});
      assert.ok(tended.savedRhythms,JSON.stringify(tended.errors));data.savedRhythms=tended.savedRhythms;
      data.datedRhythmCompletions.push({id:'polish-tended-long',rhythmId:tendedId,effectiveDate:date,localTime:'09:46',timeZone:'America/New_York',completedAt:`${date}T14:46:00.000Z`,recordedAt:`${date}T14:46:00.000Z`});
      data.activeRhythmCompletions=[{rhythmId:tendedId,completionId:'polish-tended-long'}];data.completedRhythmIds=[tendedId];
      data.rhythmHistoryIds=data.savedRhythms.map(rhythm=>rhythm.id);
      data.strength.workouts=[{id:'polish-strength-old',date:addCalendarDays(date,-30),muscleIds:['chest','biceps'],workoutName:'Upper body'},{id:'polish-strength-recent',date:addCalendarDays(date,-1),muscleIds:['abs','quads'],workoutName:'Core and legs'}];
    }
    const raw=JSON.stringify(createPreviewEnvelope(data));
    const parsed=parsePreviewBackup(raw,date);assert.ok(parsed.valid,parsed.valid?'':parsed.message);
    return {data,raw};
}
