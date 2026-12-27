// DM login: checks the DM's password once and hands back a signed session, which the
// pages send with every DM action instead of the password (see netlify/lib/publish.mjs).
// Called by dm-login.js. A wrong password locks that visitor out for 5 minutes.
//
// POST JSON: { password }  ->  { ok: true, session, expires }   (expires: ms since 1970)

import { json, checkPassword, createSession, dmFunction } from '../lib/publish.mjs';

export default dmFunction(10_000, async (input) => {
  return json(200, { ok: true, ...createSession() });
}, { world: false, auth: (input, req, context) => checkPassword(input.password, req, context) });
