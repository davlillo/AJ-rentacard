import {test} from 'node:test';
import assert from 'node:assert/strict';
import {businessCommandError} from '../src/lib/supabase/business';

test('vehicle creation failures keep an actionable message instead of a connection claim',()=>{
  const duplicate=businessCommandError({code:'23505',
    message:'duplicate key value violates unique constraint "vehicles_known_plate_key"'});
  assert.match(duplicate,/ya existe un vehículo con esa placa/i);
  assert.doesNotMatch(duplicate,/conexión/i);

  assert.match(businessCommandError({code:'P0001',message:'CONFIRMED_ODOMETER_REQUIRED'}),/kilometraje/i);
  assert.match(businessCommandError({code:'P0001',message:'INVALID_UNVERIFIED_FIELDS'}),/datos pendientes de verificar/i);
  assert.match(businessCommandError({code:'P0001',message:'INVALID_OWNER'}),/propietario/i);
  // A genuinely unknown failure still says it was not saved, but never pretends to know why.
  assert.match(businessCommandError({code:'PGRST301',message:'unexpected'}),/No se guardó el registro/);
});
