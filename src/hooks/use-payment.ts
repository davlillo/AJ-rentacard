'use client';
import {useEffect,useState} from 'react';
import {useBusiness} from './use-business';
import {localToday} from '@/lib/supabase/billing';
import {loadDiary} from '@/lib/supabase/diary';
import {CREDIT_METHOD,knownAccounts,suggestedAccount} from '@/controladores/payment-methods';

export interface PaymentChoice {method:string;account:string;accounts:string[];setMethod:(method:string)=>void;setAccount:(account:string)=>void;suggest:(method:string)=>string;}
// One payment choice for every form that moves money: the same methods, the same accounts and the
// same suggestion, so the diary never splits one box into several spellings of its name.
export function usePayment(initialMethod='Efectivo'):PaymentChoice{
  const {data,can}=useBusiness();
  const [method,setMethod]=useState(initialMethod);
  const [picked,setPicked]=useState<string|null>(null);const [diaryAccounts,setDiaryAccounts]=useState<string[]>([]);
  const readable=can('expenses.read');
  useEffect(()=>{let active=true;
    // Only a convenience list: without it the form still offers the main box and a typed account.
    if(readable)void loadDiary(localToday(),localToday()).then(diary=>{if(active)setDiaryAccounts(diary.accounts);}).catch(()=>{});
    return()=>{active=false;};},[readable]);
  const accounts=knownAccounts(data.movements.map(movement=>movement.account),diaryAccounts);
  const suggest=(next:string):string=>suggestedAccount(next,data.movements);
  return {method,account:picked??suggest(method===CREDIT_METHOD?'Efectivo':method),accounts,suggest,
    setMethod:next=>{setMethod(next);setPicked(null);},setAccount:setPicked};
}
