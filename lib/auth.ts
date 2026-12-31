import { after } from 'next/server';
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { getDb } from './db';
import { accountDeletion } from './account-deletion';
import { cloudConfigured, recoveryConfigured, verificationConfigured, verificationRequired } from './config';

let instance: ReturnType<typeof createAuth> | undefined;
export function getAuth() {
  if (!cloudConfigured()) throw new Error('Account setup is required.');
  return instance ??= createAuth();
}
async function sendAccountEmail(email:string,subject:string,text:string) {
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST', headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},
    body:JSON.stringify({from:process.env.AUTH_EMAIL_FROM,to:email,subject,text}),
    signal:AbortSignal.timeout(8000),
  });
  if(!response.ok)throw new Error('Account email could not be sent.');
}
function queueAccountEmail(email:string,subject:string,text:string) {
  // Keep delivery failures and send-time differences out of the auth response.
  after(async()=>{try{await sendAccountEmail(email,subject,text);}catch{console.error('Stock & Simmer account email delivery failed.');}});
}
function createAuth() {
  return betterAuth({
    appName:'Stock & Simmer',
    secret:process.env.BETTER_AUTH_SECRET,
    baseURL:process.env.BETTER_AUTH_URL,
    trustedOrigins:[new URL(process.env.BETTER_AUTH_URL!).origin],
    database:prismaAdapter(getDb(),{provider:'postgresql'}),
    plugins:[accountDeletion],
    emailAndPassword:{
      enabled:true, minPasswordLength:12, maxPasswordLength:128,
      revokeSessionsOnPasswordReset:true,resetPasswordTokenExpiresIn:60*30,
      requireEmailVerification:verificationRequired(),
      ...(recoveryConfigured()?{sendResetPassword:async({user,url}:{user:{email:string};url:string})=>{
        queueAccountEmail(user.email,'Reset your Stock & Simmer password',`Reset your password using this link:\n${url}\n\nIf you did not request this, you can ignore this email.`);
      }}:{}),
    },
    ...(verificationConfigured()?{emailVerification:{
      sendOnSignUp:true, sendOnSignIn:verificationRequired(), expiresIn:60*60, autoSignInAfterVerification:false,
      sendVerificationEmail:async({user,url}:{user:{email:string};url:string})=>{
        queueAccountEmail(user.email,'Verify your Stock & Simmer email',`Confirm your email address using this link:\n${url}\n\nIf you did not create this account, you can ignore this email.`);
      },
    }}:{}),
    session:{expiresIn:60*60*24*30,updateAge:60*60*24},
    rateLimit:{enabled:true,storage:'database',window:60,max:60,customRules:{'/sign-in/email':{window:60,max:10},'/sign-up/email':{window:60,max:5},'/request-password-reset':{window:60,max:3},'/reset-password':{window:60,max:5},'/send-verification-email':{window:60,max:3},'/delete-kitchen-account':{window:60,max:5}}},
    advanced:{ipAddress:{ipAddressHeaders:process.env.VERCEL?['x-vercel-forwarded-for']:[]}},
  });
}
