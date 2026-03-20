export function getConfig() {
  const password = process.env.PROTON_COMMON_PASSWORD;
  if (!password) {
    console.error("Error: PROTON_COMMON_PASSWORD env var is not set.");
    process.exit(1);
  }

  const usernames = (process.env.PROTON_COMMON_USERNAMES ?? "").split(";").map(s => s.trim()).filter(Boolean);
  if (usernames.length === 0) {
    console.error("Error: PROTON_COMMON_USERNAMES env var is not set.");
    process.exit(1);
  }

  const smtpPort = Number(process.env.PROTON_SMTP_PORT ?? 1025);
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    console.error(`Error: Invalid PROTON_SMTP_PORT "${process.env.PROTON_SMTP_PORT}". Must be 1-65535.`);
    process.exit(1);
  }

  const imapPort = Number(process.env.PROTON_IMAP_PORT ?? 1143);
  if (!Number.isInteger(imapPort) || imapPort < 1 || imapPort > 65535) {
    console.error(`Error: Invalid PROTON_IMAP_PORT "${process.env.PROTON_IMAP_PORT}". Must be 1-65535.`);
    process.exit(1);
  }

  const host = process.env.PROTON_COMMON_HOSTNAME ?? "127.0.0.1";
  const security = process.env.PROTON_COMMON_SECURITY ?? "STARTTLS";

  return {
    smtp: { host, port: smtpPort, security },
    imap: { host, port: imapPort, security },
    password,
    usernames,
  };
}
