import nodemailer from "nodemailer";
import { getConfig } from "./config";
import { existsSync } from "fs";
import { basename, extname, resolve } from "path";
import { lookup } from "mime-types";

export interface SendOptions {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  body: string;
  html?: boolean;
  attachments?: string[];
  replyTo?: string;
}

export async function sendMail(opts: SendOptions) {
  const config = getConfig();

  if (!config.usernames.includes(opts.from)) {
    console.error(`Error: "${opts.from}" is not a registered email.`);
    console.error(`Available: ${config.usernames.join(", ")}`);
    process.exit(1);
  }

  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: false,
    requireTLS: config.smtp.security === "STARTTLS",
    auth: {
      user: opts.from,
      pass: config.password,
    },
    tls: {
      rejectUnauthorized: config.smtp.host !== "127.0.0.1" && config.smtp.host !== "localhost",
    },
  });

  const attachments = (opts.attachments ?? []).map((filePath) => {
    const resolved = resolve(filePath);
    if (!existsSync(resolved)) {
      console.error(`Attachment not found: ${resolved}`);
      process.exit(1);
    }
    return {
      filename: basename(resolved),
      path: resolved,
      contentType: lookup(extname(resolved)) || "application/octet-stream",
    };
  });

  const message: nodemailer.SendMailOptions = {
    from: opts.from,
    to: opts.to.join(", "),
    subject: opts.subject,
    attachments,
    ...(opts.cc && { cc: opts.cc.join(", ") }),
    ...(opts.bcc && { bcc: opts.bcc.join(", ") }),
    ...(opts.replyTo && { replyTo: opts.replyTo }),
  };

  if (opts.html) {
    message.html = opts.body;
  } else {
    message.text = opts.body;
  }

  const info = await transporter.sendMail(message);
  console.log(`✅ Sent! Message ID: ${info.messageId}`);
  return info;
}
