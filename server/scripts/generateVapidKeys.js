'use strict';
require('dotenv').config();
if(process.env.VAPID_PUBLIC_KEY || process.env.VAPID_PRIVATE_KEY){console.error('Existing VAPID keys detected. Keep them; rotating keys requires resubscribing browsers.');process.exitCode=1;}else{
 const keys=require('web-push').generateVAPIDKeys();
 console.log('Copy these values into server/.env (keep the private key secret):');
 console.log('VAPID_SUBJECT=mailto:your-email@example.com');
 console.log('VAPID_PUBLIC_KEY='+keys.publicKey);
 console.log('VAPID_PRIVATE_KEY='+keys.privateKey);
}
