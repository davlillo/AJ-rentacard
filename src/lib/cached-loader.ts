// A small keyed cache for an expensive shared read. It never returns another key's value: the
// caller passes the session's user id, so a signed-out or different user can never read a cached
// workspace. Concurrent callers share one request; force starts a new one after a command commits.
export interface CachedLoadOptions {force?:boolean;}
export interface CachedLoader<T> {
  load(key:string,options?:CachedLoadOptions):Promise<T>;
  clear():void;
}
export function createCachedLoader<T>(loader:()=>Promise<T>,ttlMs:number,now:()=>number=Date.now):CachedLoader<T>{
  let cache:{key:string;at:number;value:T}|null=null;
  let inFlight:{key:string;promise:Promise<T>}|null=null;
  let generation=0;
  return {
    load(key,options){
      const force=options?.force===true;
      if(force)generation++;
      if(!force&&cache&&cache.key===key&&now()-cache.at<ttlMs)return Promise.resolve(cache.value);
      if(!force&&inFlight&&inFlight.key===key)return inFlight.promise;
      const token=generation;
      let promise:Promise<T>;
      promise=loader().then(value=>{
        // A response that started before a forced refresh or a sign-out must not repopulate the cache.
        if(token===generation)cache={key,at:now(),value};
        return value;
      }).finally(()=>{if(inFlight?.promise===promise)inFlight=null;});
      inFlight={key,promise};
      return promise;
    },
    clear(){generation++;cache=null;inFlight=null;},
  };
}
