// DM login: checks the DM's password once and hands back a signed session, which the
// pages send with every DM action instead of the password (see netlify/lib/publish.mjs).
// Called by dm-login.js. A wrong password locks that visitor out for 5 minutes.
//
// POST JSON: { password }  ->  { ok: true, session, expires }   (expires: ms since 1970)

import { json, missingSetup, checkPassword, readBody, createSession } from '../lib/publish.mjs';

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, 10_000);
  if (error) return error;
  const denied = await checkPassword(input.password, req, context);
  if (denied) return denied;
  return json(200, { ok: true, ...createSession() });
};
