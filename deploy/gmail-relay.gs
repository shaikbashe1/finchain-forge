// Google Apps Script: sends the app's emails from YOUR Gmail over HTTPS (free hosts block SMTP).
const SECRET = "CHANGE-THIS-to-a-long-random-phrase";
function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (d.secret !== SECRET) return reply({ ok: false, error: "bad secret" });
  MailApp.sendEmail({ to: d.to, subject: d.subject, body: d.text, name: "FinChain Forge" });
  return reply({ ok: true });
}
function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
