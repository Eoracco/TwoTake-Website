// Runs once a day (see vercel.json). Vercel sends CRON_SECRET as a bearer token.
import { handler, send, bearer, sameSecret, HttpError } from './_lib/http.js';
import { syncDownloads } from './_lib/asc.js';

export default handler(async (req, res) => {
  if (!sameSecret(bearer(req), process.env.CRON_SECRET)) throw new HttpError(401, 'Not allowed');
  send(res, 200, await syncDownloads());
});
