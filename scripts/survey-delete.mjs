#!/usr/bin/env node
// Deletes one account's survey answers. Use it when staff delete an account:
// the Console does this itself when the owner deletes their own.
//   node --env-file=.env scripts/survey-delete.mjs <account id>
// Needs KV_REST_API_URL and KV_REST_API_TOKEN (same values as in Vercel).
import { SURVEY_IDS } from '../src/product-survey.mjs';
import { redis } from './survey-results.mjs';

const account = process.argv[2] || '';
try {
  if (process.argv.length !== 3 || !/^[\x21-\x7e]{1,200}$/.test(account)) throw new Error('Give one account id.');
  let deleted = 0;
  for (const id of SURVEY_IDS) deleted += await redis(['HDEL', `survey:${id}:answers`, account]);
  console.log(deleted ? `Deleted the survey answers of ${account}.` : `${account} has no survey answers.`);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
