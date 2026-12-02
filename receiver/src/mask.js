// Mask PII before anything reaches logs or Slack.
export function maskEmail(s) {
  return String(s).replace(/([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g, '$1***@$2');
}
export function maskCard(s) {
  return String(s).replace(/\b\d{12,19}\b/g, (m) => '*'.repeat(m.length - 4) + m.slice(-4));
}
export const mask = (s) => maskCard(maskEmail(s));
export function log(step, fields = {}) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), step, ...JSON.parse(mask(JSON.stringify(fields))) }));
}
