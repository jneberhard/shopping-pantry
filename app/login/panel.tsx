'use client';
import {useEffect,useState} from 'react';
import FooterLinks from '../footer-links';

type Mode='signin'|'signup'|'forgot'|'reset';
export default function AccountPanel({configured,recovery,verifyBeforeSignIn}:{configured:boolean;recovery:boolean;verifyBeforeSignIn:boolean}){
  const [mode,setMode]=useState<Mode>('signin');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[showPassword,setShowPassword]=useState(false);
  const [resetToken,setResetToken]=useState('');
  const [joining,setJoining]=useState(false);
  useEffect(()=>{
    const params=new URLSearchParams(location.search);
    const returnToInvite=params.get('next')==='join';
    setJoining(returnToInvite);
    if(params.has('reset-password')){
      const token=params.get('token');
      if(token&&!params.has('error')){setResetToken(token);setMode('reset');}
      else{setMode(recovery?'forgot':'signin');setError('That reset link is invalid or expired. Request a new one.');}
    }else if(params.has('email-verified')){
      if(params.has('error'))setError('That verification link is invalid or expired. Sign in to request a new one.');
      else setNotice('Email verification complete. You can sign in now.');
    }
    if(params.has('reset-password')||params.has('email-verified'))history.replaceState(null,'',location.pathname+(returnToInvite?'?next=join':''));
  },[recovery]);
  function change(next:Mode){if(busy)return;setMode(next);setError('');setNotice('');setShowPassword(false);if(next!=='reset')setResetToken('');}
  async function submit(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();if(!configured||busy)return;
    setBusy(true);setError('');setNotice('');
    const data=Object.fromEntries(new FormData(event.currentTarget));
    const endpoint={signup:'sign-up/email',forgot:'request-password-reset',reset:'reset-password',signin:'sign-in/email'}[mode];
    const returnHint=joining?'&next=join':'';
    const callbackURL=location.origin+'/login?email-verified=1'+returnHint;
    const email=String(data.email||'').trim();
    const body=mode==='forgot'?{email,redirectTo:location.origin+'/login?reset-password=1'+returnHint}:mode==='reset'?{token:resetToken,newPassword:data.password}:{...data,email,callbackURL};
    try{
      const response=await fetch('/api/auth/'+endpoint,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      if(!response.ok){
        const result=await response.json().catch(()=>({}));
        if(result.code==='EMAIL_NOT_VERIFIED'){setNotice('Check your inbox for a verification link, then sign in again.');return;}
        setError(response.status===429?'Too many attempts. Please wait a minute and try again.':response.status>=500?'Account services are unavailable. Please try again shortly.':mode==='reset'?'That reset link is invalid or expired. Request a new one.':mode==='signin'?'Your email or password did not match. Please try again.':'We could not complete that request. Check your details or try signing in.');
        return;
      }
      if(mode==='forgot'){setNotice('If an account matches this email, a reset link is on its way.');return;}
      if(mode==='reset'){setResetToken('');setShowPassword(false);setMode('signin');setNotice('Password updated. Sign in with your new password.');return;}
      if(mode==='signup'&&verifyBeforeSignIn){setMode('signin');setShowPassword(false);setNotice('Check your inbox to verify your email before signing in.');return;}
      try{localStorage.removeItem('pantry-table-offline-session');}catch{}
      const inviteFragment=/^#[a-zA-Z0-9_-]{43}$/.test(location.hash)?location.hash:'';
      location.assign(joining?'/join'+inviteFragment:'/');
    }catch{setError('We could not connect. Check your internet connection and try again.');}
    finally{setBusy(false);}
  }
  return <div className="login-shell">
    <section className="login-story"><a href="/" className="login-brand"><img src="/icon.svg" alt=""/>stock & simmer</a><div className="login-story-copy"><div className="eyebrow">YOUR KITCHEN, CONNECTED</div><h1>A little planning.<br/>A lot to come home to.</h1><p>Your pantry, favorite recipes, and week ahead.<br/>Together, wherever life takes you.</p><div className="login-features"><div><span>▤</span><p><strong>One kitchen. Every device.</strong>Start on your iPad. Pick up on your iPhone.</p></div><div><span>▦</span><p><strong>Good meals, remembered.</strong>Your meal plans and cooking history, kept together.</p></div><div><span>♧</span><p><strong>A list that keeps up.</strong>Shop for what you need, with what you have in mind.</p></div></div></div><small>Made for real life. And really good food.</small></section>
    <section className="login-form-side"><a className="login-back" href="/">Back to your kitchen</a><div className="login-form-wrap"><div className="eyebrow">A PLACE AT YOUR TABLE</div><h2>{mode==='signup'?'Make yourself at home.':mode==='forgot'?'A fresh start.':mode==='reset'?'Choose a new password.':'Welcome back.'}</h2><p>{mode==='signup'?'Create an account to keep your kitchen with you.':mode==='forgot'?'We’ll send you a link to reset your password.':mode==='reset'?'Use at least 12 characters.':'Sign in to your kitchen. Pick up where you left off.'}</p>
      {!configured&&<div className="sync-banner" role="status">Cloud accounts are being prepared. You can keep using your local kitchen while setup is completed.</div>}
      {(mode==='signin'||mode==='signup')&&<div className="login-tabs"><button onClick={()=>change('signin')} className={mode==='signin'?'active':''} type="button">Sign in</button><button onClick={()=>change('signup')} className={mode==='signup'?'active':''} type="button">Create account</button></div>}
      <form key={mode} onSubmit={submit}>
        {mode==='signup'&&<label className="field"><span>Your name</span><input name="name" autoComplete="name" maxLength={100} required/></label>}
        {mode!=='reset'&&<label className="field"><span>Email address</span><input name="email" type="email" autoComplete="email" maxLength={254} placeholder="you@example.com" required/></label>}
        {mode!=='forgot'&&<label className="field"><span>{mode==='reset'?'New password':'Password'}</span><div className="password-input"><input name="password" type={showPassword?'text':'password'} autoComplete={mode==='signin'?'current-password':'new-password'} minLength={mode==='signin'?1:12} maxLength={128} required/><button type="button" aria-label={showPassword?'Hide password':'Show password'} onClick={()=>setShowPassword(!showPassword)}>{showPassword?'Hide':'Show'}</button></div></label>}
        {mode==='signup'&&<p className="help-text">Use at least 12 characters. You can import your saved local kitchen after signing in.</p>}
        {error&&<p className="form-error" role="alert">{error}</p>}{notice&&<p className="login-success" role="status">{notice}</p>}
        <button className="button primary login-submit" type="submit" disabled={busy||!configured}>{busy?'One moment…':mode==='signup'?'Create your account':mode==='forgot'?'Send reset link':mode==='reset'?'Save new password':'Sign in to your kitchen'}</button>
      </form>
      {mode==='signin'&&recovery&&<button className="text-button" onClick={()=>change('forgot')}>Forgot your password?</button>}
      {mode==='reset'&&recovery&&<button className="text-button" onClick={()=>change('forgot')}>Request a new reset link</button>}
      {(mode==='forgot'||mode==='reset')&&<button className="text-button" onClick={()=>change('signin')}>Back to sign in</button>}
      <footer className="login-footnote login-policy-footer"><FooterLinks /></footer>
    </div></section>
  </div>;
}
