-- Reverses 20261202000200_session_permissions.sql. The bag of permissions was an additive read
-- helper; the existing per-permission functions and every case RPC remain untouched.
drop function if exists public.collection_case_files(uuid[],text[]);
drop function if exists public.session_permissions();
