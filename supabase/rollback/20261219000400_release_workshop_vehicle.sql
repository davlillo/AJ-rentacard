-- Vehicles already released stay available; only the command disappears.
drop function if exists public.release_workshop_vehicle(jsonb,uuid);
