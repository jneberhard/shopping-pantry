import type { NextConfig } from 'next';
const config: NextConfig = {
  poweredByHeader: false,
  serverExternalPackages: ['pg', '@prisma/adapter-pg'],
  async headers() {
    return [{source:'/login',headers:[{key:'Referrer-Policy',value:'no-referrer'},{key:'Cache-Control',value:'no-store'}]}, { source: '/api/:path*', headers: [{key:'Cache-Control',value:'no-store'}, {key:'X-Content-Type-Options',value:'nosniff'}] }];
  },
};
export default config;
