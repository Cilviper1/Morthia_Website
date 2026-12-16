// DM login: checks the upload password so the pages can show the DM's links
// (Editor, Manage regions). Called by dm-login.js. Nothing is unlocked here:
// every DM page still asks the server for the password before changing anything.
//
// POST JSON: { password }  ->  { ok: true }  (or an error, with the 5-minute lock)

import { json, missingSetup, checkPassword, readBody } from '../lib/publish.mjs';

export default async (req, context) => {
  if (req.method !== 'POST') return json(405, { error: 'Use POST' });
  const setup = missingSetup();
  if (setup) return setup;

  const { input, error } = await readBody(req, 10_000);
  if (error) return error;
  const denied = await checkPassword(input.password, req, context);
  if (denied) return denied;
  return json(200, { ok: true });
};
