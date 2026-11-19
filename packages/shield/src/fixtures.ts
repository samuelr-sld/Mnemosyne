// Hand-written test fixtures. Fake secrets are assembled at runtime so secret scanners and push protection do not flag the repo.
// Fake identities only: "Juan Dela Cruz", 0917 000 0000, example.com.
export const FAKE = {
  openaiKey: 'sk-' + 'test' + 'FAKE'.repeat(10),
  githubToken: 'gh' + 'p_' + 'a1B2'.repeat(9),
  awsKey: 'AK' + 'IA' + 'TEST'.repeat(4),
  slackToken: 'xo' + 'xb-' + '1234567890-abcdefgh',
  jwt: 'ey' + 'JfakeHeader1' + '.' + 'fakePayload12' + '.' + 'fakeSig',
  bearer: 'Bearer ' + 'abcdefgh'.repeat(3),
  pem: ['-----BEGIN ' + 'RSA PRIVATE KEY-----', 'FAKEBODYLINEONE', 'FAKEBODYLINETWO', '-----END ' + 'RSA PRIVATE KEY-----'].join('\n'),
  pgUri: 'postgres' + '://app_user:' + 'fakePass123' + '@10.0.0.5:5432/appdb',
  email: 'juan.delacruz@example.com',
  mobile: '09170000000',
  card: '4111 1111 1111 1111', // Luhn-valid test number
  pcn: '1234-5678-9012-3456', // 16 digits, fails Luhn
  psn: '1234-5678-9012',
  tin: '123-456-789',
  ssn: '123-45-6789',
};
