import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCachedLoader} from '../src/lib/cached-loader';

test('a cached loader serves one key inside its ttl and isolates another user key',async()=>{
  let calls=0;let clock=0;
  const cache=createCachedLoader(async()=>({version:++calls}),1000,()=>clock);
  const first=await cache.load('user-a');
  assert.equal(calls,1);
  const second=await cache.load('user-a');
  assert.equal(calls,1);assert.equal(second,first);
  // Another session key can never receive the first user's cached workspace.
  await cache.load('user-b');
  assert.equal(calls,2);
  // An expired entry is reloaded; a forced read ignores the ttl.
  clock=2000;await cache.load('user-a');assert.equal(calls,3);
  clock=2100;await cache.load('user-a',{force:true});assert.equal(calls,4);
  cache.clear();await cache.load('user-a');assert.equal(calls,5);
});

test('concurrent callers share one request and a rejection is not cached',async()=>{
  let calls=0;let release:(value:{version:number})=>void=(()=>{});
  const single=createCachedLoader(()=>{calls++;return new Promise<{version:number}>(resolve=>{release=resolve;});},1000,()=>0);
  const first=single.load('user');
  const second=single.load('user');
  assert.equal(calls,1);
  release({version:1});
  assert.equal((await first).version,1);
  assert.equal((await second).version,1);

  let attempts=0;
  const flaky=createCachedLoader(async()=>{attempts++;if(attempts===1)throw new Error('offline');return {version:attempts};},1000,()=>0);
  await assert.rejects(flaky.load('user'),/offline/);
  const recovered=await flaky.load('user');
  assert.equal(attempts,2);assert.equal(recovered.version,2);
});

test('a forced read does not reuse a request that started before a command',async()=>{
  let calls=0;const resolvers:Array<(value:number)=>void>=[];
  const cache=createCachedLoader(()=>{calls++;return new Promise<number>(resolve=>resolvers.push(resolve));},1000,()=>0);
  const old=cache.load('user');
  const fresh=cache.load('user',{force:true});
  assert.equal(calls,2);
  resolvers[1](2);resolvers[0](1);
  assert.equal(await fresh,2);
  assert.equal(await old,1);
  // The old response must not overwrite the fresh cache written after the command.
  const after=await cache.load('user');
  assert.equal(after,2);assert.equal(calls,2);
});
