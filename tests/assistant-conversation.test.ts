import {test} from 'node:test';
import assert from 'node:assert/strict';
import {messagesToSend,storeConversation,storedConversation,type AssistantMessage} from '../src/controladores/assistant-conversation';
import {validateRequest} from '../supabase/functions/assistant/contract';

const proposal={id:'p1',summary:'Registrar gasto',fields:[{label:'Importe',value:'$200.00'}],token:'firma-secreta'};
function memory():Storage{
  const values=new Map<string,string>();
  return {get length(){return values.size;},clear:()=>values.clear(),key:index=>[...values.keys()][index]??null,getItem:key=>values.get(key)??null,
    setItem:(key,value)=>{values.set(key,value);},removeItem:key=>{values.delete(key);}};
}
test('a long conversation is always accepted by the service and keeps the last question',()=>{
  const history:AssistantMessage[]=Array.from({length:60},(_,index)=>({role:index%2?'assistant' as const:'user' as const,content:`${index} `+'respuesta larga '.repeat(500)}));
  const sent=messagesToSend([...history,{role:'user',content:'última pregunta'}]);
  assert.equal(sent.at(-1)?.content,'última pregunta');assert.doesNotThrow(()=>validateRequest({messages:sent}));
});
test('the model receives what was proposed, never the signature',()=>{
  const [,answer]=messagesToSend([{role:'user',content:'gasté 200'},{role:'assistant',content:'Revise',proposal}]);
  assert.match(answer.content,/Importe: \$200\.00/);assert.doesNotMatch(answer.content,/firma-secreta/);
});
test('the conversation returns only to the same person and an open proposal comes back expired',()=>{
  const storage=memory();const messages:AssistantMessage[]=[{role:'user',content:'hola'},{role:'assistant',content:'Revise',proposal}];
  storeConversation(storage,{user:'ana',messages,states:{}});
  assert.doesNotMatch(storage.getItem('aj-asistente')!,/firma-secreta/);
  assert.equal(storedConversation(storage,'ana')?.states.p1,'expired');
  assert.equal(storedConversation(storage,'luis'),null);assert.equal(storedConversation(storage,'ana'),null);
});
