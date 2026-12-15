# Job Applier Agent: A Learning Handbook

Valerie Jerono Kiprop. Started December 2026.

## 1. Purpose

We learn AI by building something useful: an agent that finds jobs, prepares applications and tracks them. Every concept in this handbook is tied to a job the agent does. Each time we learn or change something, we record it here.

**Our rule of learning:** meet a problem, learn the concept that solves it, apply it, test it, and write down what happened.

## 2. The flow of a job

1. **Find:** read job emails and public job boards.
2. **Match:** score each job against the master CV.
3. **Record:** save contacts, deadline, method of application and requirements.
4. **Draft:** write a tailored CV and cover letter.
5. **Check:** look for unsupported claims and missing keywords, then revise once.
6. **Act:** save a Gmail draft, or send when automatic sending is switched on.
7. **Track:** update the Excel sheet.
8. **Follow up:** each Monday, summarise the week and ask for status updates.

Jobs that need a website form, a video or other extras are marked **Manual action** for a person to complete.

## 3. The ladder

| Level | What the AI can do | In our agent |
|---|---|---|
| 1 Generate | One request, one answer | Scores the job and drafts documents |
| 2 Converse | Revises after feedback | Web page only |
| 3 Ground | Checks answers against a trusted source | Checks claims against the CV |
| 4 Use tools | Relies on functions outside the model | Keyword count in code |
| 5 Plan | Reviews its work and tries again | One fixed revision |
| 6 Act | Changes something in the real world | Drafts or sends email, updates the tracker |

This is an **agentic workflow**: our code decides the order of the steps. A fuller agent would choose its own tools and steps.

## 4. What AI is

| Term | Plain meaning | Example |
|---|---|---|
| Artificial intelligence | Software doing tasks we associate with human judgement | Spam filters |
| Machine learning | Learning patterns from data | Claims prediction |
| Deep learning | Machine learning with many-layered neural networks | Image recognition |
| Generative AI | Producing new content | Drafting a letter |
| Large language model | A model that predicts the next piece of text | Gemini, Claude |
| Agentic AI | A model inside a system that takes actions | Our agent |

**Other facets to explore:** computer vision (images), speech (hearing and speaking), natural language processing (text), recommender systems (ranking choices), forecasting, reinforcement learning (learning from rewards), robotics, and responsible AI (fairness, privacy, safety and explainability).

**A note on utility.** In AI theory, a utility-based agent compares options by how desirable their outcomes are. Our fit score is a first, simple version. A richer one could weigh fit, pay, location, deadline and chance of reply.

## 5. Concepts we are using

| Concept | Plain meaning | Where we meet it |
|---|---|---|
| Inference | Running a trained model | Each call to Gemini |
| Token | A chunk of text | Long CVs use up free limits |
| Context window | How much a model can consider at once | Advert plus CV |
| Prompt | Instructions to a model | Writing and checking instructions |
| Structured output | A fixed reply format | The fit score in JSON |
| Hallucination | Confident but false content | An invented skill |
| Grounding | Tying answers to a source | The claim check |
| Orchestration | Code that decides what runs next | The ladder and daily run |
| State | Memory between runs | The tracker in Gmail |
| Human in the loop | A person approves actions | Reviewing drafts |
| Prompt injection | Text that tries to hijack a model | Instructions hidden in an advert |
| API and API key | A service doorway and its password | Calling Gemini |
| Serverless and cron | Code run on demand, on a timer | The daily Vercel run |

**Still to learn:** embeddings (meaning as numbers), retrieval-augmented generation (fetching relevant passages first), fine-tuning (further training on examples) and evaluation (measuring quality).

## 6. Technologies we use, and why

| Technology | Job it does | Why |
|---|---|---|
| GitHub | Stores the code and its history | Keep the repository private |
| Vercel | Runs the app and the daily timer | Works while our computer is off |
| Node.js | The programming environment | Suits Vercel |
| Gemini API | The main language model | Free tier that can take a long CV |
| Groq | A backup model when Gemini has no quota | Fast; its free limits only suit shorter requests |
| Gmail (IMAP and SMTP) | Reads jobs, sends mail, holds the CV and tracker | No separate database or file storage |
| Remotive, Arbeitnow, Jobicy, RSS | Job sources | No key required |
| ExcelJS | Writes the tracker | Familiar format |
| docx, mammoth, unpdf | Writes and reads documents | Handles Word and PDF |
| Docker | Packages the app so it runs the same anywhere | Lets others run it on their own computer | |
| Nodemailer, ImapFlow, mailparser | Handle email | Draft, send and read |

## 7. Technologies we are not using yet, and why

| Technology | What it offers | Why not now | When to revisit |
|---|---|---|---|
| Hugging Face | Models, datasets and demos | We rent one model and need no other | To shortlist jobs with embeddings |
| Ollama | Runs models on your computer | Runs stop when the computer is off | If privacy matters more than availability |
| Unsloth | Cheaper fine-tuning | We have no tested examples to train on | If prompting proves insufficient |
| OpenRouter, Together AI | Access to many models | One model is enough to start | To compare models |
| Replicate | Hosted models, including image and video | We only process text | If we add video work |
| Kaggle | Datasets, notebooks, competitions | No model training yet | For practice and experiments |
| A database | Structured storage | The Gmail tracker is enough for one user | If more people use the app |
| Agent frameworks | Ready-made orchestration | Plain code is easier to learn from | When steps become complex |

## 8. Guardrails

- Claim only what the master CV supports. The model check can miss things, so read every draft.
- Keep automatic sending off until a week of drafts has been reviewed.
- Never pay to apply for a job.
- On Gemini's free tier, Google may use submitted data to improve its products. Remove ID numbers and referees' contacts from the CV.
- Keep keys out of GitHub.
- Respect each job site's terms.

## 9. Where we are

- [x] Code for the ladder, job sources, tracker and weekly summary written
- [x] Basic checks passed with a stand-in model
- [ ] Master CV emailed to Gmail
- [ ] Keys created
- [ ] Deployed on Vercel
- [ ] Tested against live Gmail, job sites and Gemini
- [ ] Twenty real adverts reviewed
- [ ] Automatic sending decided

## 10. Learning log

| Date | Problem met | Concept learned | What we changed | Result |
|---|---|---|---|---|
| 14 Dec 2026 | One prompt cannot check itself | The ladder from generation to action | Added grounding and revision | Not yet tested live |
| 15 Dec 2026 | The first interface hid errors and was hard to use | Interface design and clear error messages | Rebuilt the site with status cards, tabs and a jobs table | Not yet tested |
| 15 Dec 2026 | The app should run on any platform | Containers, one codebase with several entry points | Added Docker and a local server | Not yet tested |
| 15 Dec 2026 | One free model can run out of quota | Failover between providers | Added Gemini then Groq fallback | Not yet tested live |

## 11. Evaluation sheet

Record twenty real adverts before changing models or tools.

| Advert | Your verdict: fit or not | Agent score | False claims found | What you fixed by hand |
|---|---|---|---|---|
| | | | | |
