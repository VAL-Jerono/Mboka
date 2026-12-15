# Mboka: Job Applier Agent

Finds jobs, matches them to your CV, drafts applications and tracks them. See HANDBOOK.md for the concepts and technology choices.

## What every user needs
1. At least one model key. Set `GEMINI_API_KEY` and/or `GROQ_API_KEY`; the agent uses whichever has quota at the time. Other providers (OpenRouter, Claude, Ollama) go in `LLM_*`.
2. A Gmail address with 2-Step Verification and an App Password.
3. Your CV: files in `data/cv` (docx, pdf, txt, md), or email yourself the file with the subject `MASTER CV`. Optional: `PORTFOLIO_URL`.
4. A long random `CRON_SECRET` of your own.
Copy `.env.example` to `.env` (local) or add the same names in Vercel.

## Run it your way
| | Vercel | Docker | Plain Node |
|---|---|---|---|
| Runs when your computer is off | Yes | No, unless on a server | No |
| Where your data lives | Gmail | `data/` folder and Gmail | `data/` folder and Gmail |
| Start | Import the repo, add settings | `docker compose up -d` | `npm install`, then `node --env-file=.env local/server.js` |
| Daily run | Vercel cron, 04:00 UTC | Built in, 07:00 (`CRON_SCHEDULE`) | Built in |

The checking button on the site lists the models configured. Open the site (Vercel address or http://localhost:3000), enter `CRON_SECRET`, and check the sources and portfolio before the first run.

## Tracker
It is emailed to you daily as job-tracker.xlsx. Locally a copy is also written to `data/tracker/`, overwritten each run. To change statuses, reply to the newest JOB TRACKER email with the edited file attached. Do not delete tracker emails.

## One person per deployment
Each person runs their own copy with their own keys, mailbox and CV. This is not a multi-user service: it has no accounts, and it stores no one's credentials except in your own settings.

## Limits
AUTO_SEND=false saves drafts only. At most 8 jobs checked and 3 prepared per run. Forms and videos are manual. Coverage % is not an employer's ATS score. The fact check is model-based and can miss things. Only Gmail is designed for; other mail providers are untested. The Docker setup has not been run here.
