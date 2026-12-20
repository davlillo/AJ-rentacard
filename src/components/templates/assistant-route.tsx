'use client';
import {useBusiness} from '@/hooks/use-business';
import {AsistenteScreen} from './asistente-screen';
import {AssistantChat} from './assistant-chat';
// One assistant only: the old address opens the same conversation as the menu.
export function AssistantScreen(){const {source}=useBusiness();return source==='supabase'?<AssistantChat/>:<AsistenteScreen/>;}
