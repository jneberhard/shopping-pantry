import {cloudConfigured,recoveryConfigured,verificationConfigured} from '@/lib/config';
export const dynamic='force-dynamic';
export function GET(){return Response.json({configured:cloudConfigured(),recovery:recoveryConfigured(),verification:verificationConfigured()},{headers:{'Cache-Control':'no-store'}});}
