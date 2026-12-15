import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';

const me = () => process.env.GMAIL_USER;
const auth = () => ({ user: me(), pass: process.env.GMAIL_APP_PASSWORD });

async function imap(fn) {
  const c = new ImapFlow({ host: process.env.IMAP_HOST || 'imap.gmail.com', port: 993, secure: true, auth: auth(), logger: false });
  await c.connect();
  try {
    const boxes = await c.list();
    const box = use => boxes.find(b => b.specialUse === use)?.path;
    return await fn(c, box);
  } finally { await c.logout(); }
}

async function read(c, path, query, last) {
  await c.mailboxOpen(path, { readOnly: true });
  const uids = (await c.search(query, { uid: true })) || [];
  const out = [];
  for (const uid of uids.slice(-last)) {
    const m = await c.fetchOne(uid, { source: true }, { uid: true });
    out.push(await simpleParser(m.source));
  }
  return out;
}

export const trackerFiles = () => imap(async (c, box) =>
  (await read(c, box('\\All') || 'INBOX', { subject: 'JOB TRACKER', from: me() }, 10))
    .flatMap(m => m.attachments.filter(a => a.filename?.endsWith('.xlsx')).map(a => a.content)));

async function fileText(name, buf) {
  if (/\.docx$/i.test(name)) return (await mammoth.extractRawText({ buffer: buf })).value;
  if (/\.pdf$/i.test(name)) return (await extractText(await getDocumentProxy(new Uint8Array(buf)), { mergePages: true })).text;
  if (/\.(txt|md)$/i.test(name)) return buf.toString('utf8');
  return '';
}

// Files in DATA_DIR/cv take priority; otherwise the newest email to yourself with subject MASTER CV.
export async function masterCv() {
  const dir = join(process.env.DATA_DIR || 'data', 'cv');
  const local = [];
  for (const name of await readdir(dir).catch(() => [])) local.push(await fileText(name, await readFile(join(dir, name))));
  if (local.join('').trim()) return local.join('\n\n').trim();
  return imap(async (c, box) => {
    const [m] = await read(c, box('\\All') || 'INBOX', { subject: 'MASTER CV', from: me() }, 1);
    const parts = [];
    for (const a of m?.attachments || []) parts.push(await fileText(a.filename || '', a.content));
    const text = parts.join('\n\n').trim();
    if (!text) throw new Error('Put your CV in data/cv, or email it to yourself with the subject MASTER CV (docx, pdf, txt or md)');
    return text;
  });
}

export const jobEmails = () => imap(async c =>
  (await read(c, 'INBOX', { since: new Date(Date.now() - 2 * 864e5), or: ['job', 'vacancy', 'hiring', 'career', 'position'].map(subject => ({ subject })) }, 20))
    .filter(m => !/JOB TRACKER/i.test(m.subject || '') && m.from?.value[0]?.address !== me())
    .map(m => ({ source: 'email', id: m.messageId, title: m.subject || '', text: `${m.subject}\nFrom: ${m.from?.text}\n${m.text || ''}`.slice(0, 12000) })));

export const send = msg => nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: 465, secure: true, auth: auth() }).sendMail({ from: me(), ...msg });

export async function draft(msg) {
  const raw = await new MailComposer({ from: me(), ...msg }).compile().build();
  await imap((c, box) => c.append(box('\\Drafts') || 'Drafts', raw, ['\\Draft']));
}
