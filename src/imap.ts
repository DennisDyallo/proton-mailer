import { ImapFlow } from "imapflow";
import { getConfig } from "./config";
import { simpleParser, type ParsedMail } from "mailparser";

export interface MessageEnvelope {
  uid: number;
  account: string;
  folder: string;
  from: { name: string; address: string } | null;
  to: { name: string; address: string }[];
  cc: { name: string; address: string }[];
  subject: string;
  date: string;
  flags: string[];
  hasAttachments: boolean;
}

export interface MessageFull extends MessageEnvelope {
  body: string;
  bodyFormat: "text" | "html";
  attachments: {
    filename: string;
    contentType: string;
    size: number;
    data?: string; // base64
  }[];
}

export interface InboxOptions {
  limit: number;
  unread: boolean;
  since?: string;
  from?: string;
  folder: string;
  account?: string;
}

export interface ReadOptions {
  account: string;
  folder: string;
  prefer: "text" | "html";
  includeAttachments: boolean;
}

export interface SearchOptions {
  query: string;
  limit: number;
  folder: string;
  account?: string;
  since?: string;
}

function log(msg: string) {
  process.stderr.write(`[imap] ${msg}\n`);
}

async function createClient(account: string): Promise<ImapFlow> {
  const config = getConfig();
  const client = new ImapFlow({
    host: config.imap.host,
    port: config.imap.port,
    secure: false,
    auth: { user: account, pass: config.password },
    tls: { rejectUnauthorized: config.imap.host !== "127.0.0.1" && config.imap.host !== "localhost" },
    logger: false,
  });
  await client.connect();
  return client;
}

function resolveAccounts(account?: string): string[] {
  const config = getConfig();
  if (account) {
    if (!config.usernames.includes(account)) {
      console.error(`Error: "${account}" is not a registered email.`);
      console.error(`Available: ${config.usernames.join(", ")}`);
      process.exit(1);
    }
    return [account];
  }
  return config.usernames;
}

function parseAddress(addr: any): { name: string; address: string } | null {
  if (!addr?.value?.[0]) return null;
  const a = addr.value[0];
  return { name: a.name || "", address: a.address || "" };
}

function parseAddressList(addr: any): { name: string; address: string }[] {
  if (!addr?.value) return [];
  return addr.value.map((a: any) => ({ name: a.name || "", address: a.address || "" }));
}

export async function fetchInbox(opts: InboxOptions): Promise<{ account: string; messages: MessageEnvelope[] }[]> {
  const accounts = resolveAccounts(opts.account);
  const results: { account: string; messages: MessageEnvelope[] }[] = [];

  for (const account of accounts) {
    let client: ImapFlow | null = null;
    try {
      client = await createClient(account);
      const lock = await client.getMailboxLock(opts.folder);

      try {
        // Build IMAP search query
        const searchCriteria: any = {};
        if (opts.unread) searchCriteria.seen = false;
        if (opts.since) {
          const sinceDate = new Date(opts.since);
          if (isNaN(sinceDate.getTime())) {
            log(`Invalid --since date: ${opts.since}`);
            results.push({ account, messages: [] });
            continue;
          }
          searchCriteria.since = sinceDate;
        }
        if (opts.from) searchCriteria.from = opts.from;

        const uids = await client.search(searchCriteria, { uid: true });

        if (!uids || uids.length === 0) {
          results.push({ account, messages: [] });
          continue;
        }

        // Take last N (most recent)
        const targetUids = uids.slice(-opts.limit);
        const messages: MessageEnvelope[] = [];

        for await (const msg of client.fetch(targetUids, {
          uid: true,
          envelope: true,
          flags: true,
          bodyStructure: true,
        }, { uid: true })) {
          const env = msg.envelope;
          messages.push({
            uid: msg.uid,
            account,
            folder: opts.folder,
            from: env.from?.[0] ? { name: env.from[0].name || "", address: env.from[0].address || "" } : null,
            to: (env.to || []).map((a: any) => ({ name: a.name || "", address: a.address || "" })),
            cc: (env.cc || []).map((a: any) => ({ name: a.name || "", address: a.address || "" })),
            subject: env.subject || "",
            date: env.date?.toISOString() || "",
            flags: Array.from(msg.flags || []),
            hasAttachments: hasAttachmentParts(msg.bodyStructure),
          });
        }

        // Sort by date descending (most recent first)
        messages.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        results.push({ account, messages });
      } finally {
        lock.release();
      }
    } catch (err: any) {
      log(`Error for ${account}: ${err.message}`);
      results.push({ account, messages: [] });
    } finally {
      if (client) await client.logout().catch(() => {});
    }
  }

  return results;
}

export async function fetchMessage(uid: number, opts: ReadOptions): Promise<MessageFull | null> {
  let client: ImapFlow | null = null;
  try {
    client = await createClient(opts.account);
    const lock = await client.getMailboxLock(opts.folder);

    try {
      const rawSource = await client.fetchOne(uid, { source: true, uid: true, envelope: true, flags: true, bodyStructure: true }, { uid: true });

      if (!rawSource || rawSource === false || !rawSource.source) {
        log(`Message UID ${uid} not found in ${opts.account}/${opts.folder}`);
        return null;
      }

      const parsed: ParsedMail = await simpleParser(rawSource.source);
      const env = rawSource.envelope;

      let body = "";
      let bodyFormat: "text" | "html" = "text";

      if (opts.prefer === "html" && parsed.html) {
        body = typeof parsed.html === "string" ? parsed.html : "";
        bodyFormat = "html";
      } else if (parsed.text) {
        body = parsed.text;
        bodyFormat = "text";
      } else if (parsed.html) {
        body = typeof parsed.html === "string" ? parsed.html : "";
        bodyFormat = "html";
      }

      const attachments = (parsed.attachments || []).map((att) => ({
        filename: att.filename || "unnamed",
        contentType: att.contentType || "application/octet-stream",
        size: att.size || 0,
        ...(opts.includeAttachments ? { data: att.content.toString("base64") } : {}),
      }));

      return {
        uid: rawSource.uid,
        account: opts.account,
        folder: opts.folder,
        from: env.from?.[0] ? { name: env.from[0].name || "", address: env.from[0].address || "" } : null,
        to: (env.to || []).map((a: any) => ({ name: a.name || "", address: a.address || "" })),
        cc: (env.cc || []).map((a: any) => ({ name: a.name || "", address: a.address || "" })),
        subject: env.subject || "",
        date: env.date?.toISOString() || "",
        flags: Array.from(rawSource.flags || []),
        hasAttachments: (parsed.attachments || []).length > 0,
        body,
        bodyFormat,
        attachments,
      };
    } finally {
      lock.release();
    }
  } catch (err: any) {
    log(`Error reading UID ${uid} from ${opts.account}: ${err.message}`);
    return null;
  } finally {
    if (client) await client.logout().catch(() => {});
  }
}

export async function searchMessages(opts: SearchOptions): Promise<{ account: string; messages: MessageEnvelope[] }[]> {
  const accounts = resolveAccounts(opts.account);
  const results: { account: string; messages: MessageEnvelope[] }[] = [];

  for (const account of accounts) {
    let client: ImapFlow | null = null;
    try {
      client = await createClient(account);
      const lock = await client.getMailboxLock(opts.folder);

      try {
        const searchCriteria: any = {
          or: [
            { subject: opts.query },
            { body: opts.query },
          ],
        };
        if (opts.since) {
          const sinceDate = new Date(opts.since);
          if (isNaN(sinceDate.getTime())) {
            log(`Invalid --since date: ${opts.since}`);
            results.push({ account, messages: [] });
            continue;
          }
          searchCriteria.since = sinceDate;
        }

        const uids = await client.search(searchCriteria, { uid: true });

        if (!uids || uids.length === 0) {
          results.push({ account, messages: [] });
          continue;
        }

        const targetUids = uids.slice(-opts.limit);
        const messages: MessageEnvelope[] = [];

        for await (const msg of client.fetch(targetUids, {
          uid: true,
          envelope: true,
          flags: true,
          bodyStructure: true,
        }, { uid: true })) {
          const env = msg.envelope;
          messages.push({
            uid: msg.uid,
            account,
            folder: opts.folder,
            from: env.from?.[0] ? { name: env.from[0].name || "", address: env.from[0].address || "" } : null,
            to: (env.to || []).map((a: any) => ({ name: a.name || "", address: a.address || "" })),
            cc: (env.cc || []).map((a: any) => ({ name: a.name || "", address: a.address || "" })),
            subject: env.subject || "",
            date: env.date?.toISOString() || "",
            flags: Array.from(msg.flags || []),
            hasAttachments: hasAttachmentParts(msg.bodyStructure),
          });
        }

        messages.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        results.push({ account, messages });
      } finally {
        lock.release();
      }
    } catch (err: any) {
      log(`Error searching ${account}: ${err.message}`);
      results.push({ account, messages: [] });
    } finally {
      if (client) await client.logout().catch(() => {});
    }
  }

  return results;
}

function hasAttachmentParts(structure: any): boolean {
  if (!structure) return false;
  if (structure.disposition === "attachment") return true;
  if (structure.childNodes) {
    return structure.childNodes.some((child: any) => hasAttachmentParts(child));
  }
  return false;
}
