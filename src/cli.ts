#!/usr/bin/env bun
import { Command } from "commander";
import { getConfig } from "./config";
import { sendMail } from "./send";
import { fetchInbox, fetchMessage, searchMessages } from "./imap";
import { readFileSync } from "fs";

function parsePositiveInt(value: string, name: string): number {
  const n = parseInt(value, 10);
  if (isNaN(n) || n < 1) {
    console.error(`Error: ${name} must be a positive number, got: ${value}`);
    process.exit(1);
  }
  return n;
}

const program = new Command();

program
  .name("proton-mailer")
  .description("Send and read emails via Proton Mail Bridge")
  .version("1.0.0");

program
  .command("send")
  .description("Send an email")
  .requiredOption("-f, --from <email>", "Sender email address")
  .requiredOption("-t, --to <emails...>", "Recipient email(s)")
  .requiredOption("-s, --subject <subject>", "Email subject")
  .option("-b, --body <text>", "Email body (plain text or HTML)")
  .option("-F, --file <path>", "Read body from file (.html, .txt, .md)")
  .option("--html", "Treat body as HTML", false)
  .option("-a, --attach <files...>", "File(s) to attach")
  .option("--cc <emails...>", "CC recipients")
  .option("--bcc <emails...>", "BCC recipients")
  .option("--reply-to <email>", "Reply-To address")
  .action(async (opts) => {
    if (opts.body && opts.file) {
      console.error("Error: Cannot specify both --body and --file.");
      process.exit(1);
    }

    let body = opts.body ?? "";

    if (opts.file) {
      try {
        body = readFileSync(opts.file, "utf-8");
      } catch (err: any) {
        console.error(`Error reading file "${opts.file}": ${err.message}`);
        process.exit(1);
      }
      if (opts.file.endsWith(".html") || opts.file.endsWith(".htm")) {
        opts.html = true;
      }
    }

    if (!body) {
      console.error("Error: Provide --body or --file for the email content.");
      process.exit(1);
    }

    await sendMail({
      from: opts.from,
      to: opts.to,
      subject: opts.subject,
      body,
      html: opts.html,
      attachments: opts.attach,
      cc: opts.cc,
      bcc: opts.bcc,
      replyTo: opts.replyTo,
    });
  });

program
  .command("inbox")
  .description("List recent messages (JSON to stdout)")
  .option("-l, --limit <n>", "Max messages per account", "20")
  .option("-u, --unread", "Only unread messages", false)
  .option("--since <date>", "Messages since ISO date (e.g. 2024-01-01)")
  .option("--from <address>", "Filter by sender address")
  .option("--folder <name>", "Mailbox folder", "INBOX")
  .option("--account <email>", "Query single account (default: all)")
  .action(async (opts) => {
    const results = await fetchInbox({
      limit: parsePositiveInt(opts.limit, "--limit"),
      unread: opts.unread,
      since: opts.since,
      from: opts.from,
      folder: opts.folder,
      account: opts.account,
    });
    process.stdout.write(JSON.stringify(results, null, 2) + "\n");
  });

program
  .command("read <uid>")
  .description("Fetch full message by UID (JSON to stdout)")
  .requiredOption("--account <email>", "Which account owns this message")
  .option("--folder <name>", "Mailbox folder", "INBOX")
  .option("--prefer <format>", "Preferred body format: text or html", "text")
  .option("--include-attachments", "Include base64 attachment data", false)
  .action(async (uid, opts) => {
    const message = await fetchMessage(parsePositiveInt(uid, "uid"), {
      account: opts.account,
      folder: opts.folder,
      prefer: opts.prefer as "text" | "html",
      includeAttachments: opts.includeAttachments,
    });
    if (!message) {
      console.error(`Message UID ${uid} not found.`);
      process.exit(1);
    }
    process.stdout.write(JSON.stringify(message, null, 2) + "\n");
  });

program
  .command("search <query>")
  .description("Search messages by subject/body (JSON to stdout)")
  .option("-l, --limit <n>", "Max results per account", "20")
  .option("--folder <name>", "Mailbox folder", "INBOX")
  .option("--account <email>", "Search single account (default: all)")
  .option("--since <date>", "Messages since ISO date")
  .action(async (query, opts) => {
    const results = await searchMessages({
      query,
      limit: parsePositiveInt(opts.limit, "--limit"),
      folder: opts.folder,
      account: opts.account,
      since: opts.since,
    });
    process.stdout.write(JSON.stringify(results, null, 2) + "\n");
  });

program
  .command("accounts")
  .description("List available sender email addresses")
  .action(() => {
    const config = getConfig();
    console.log("Available email addresses:");
    config.usernames.forEach((u, i) => console.log(`  ${i + 1}. ${u}`));
  });

program.parse();
