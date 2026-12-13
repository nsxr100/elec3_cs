import 'dotenv/config';
import {createGmailSender} from '../server/gmail.js';
// Self-test only; cannot target arbitrary recipients or alter notification settings.
await createGmailSender()({to:process.env.GMAIL_SENDER,subject:'Haya | Gmail connection test',text:'Haya can send notification emails through Gmail API. This is a connection test, not a payment receipt. No tenant or landlord emails were sent.'});
console.log('Gmail test sent to the configured sender account.');
