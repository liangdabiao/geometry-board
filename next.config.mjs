import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';

// Syncs wrangler bindings (D1 etc.) into `next dev` so bindings work locally,
// for more information see:
// https://opennext.js/cloudflare/dev
initOpenNextCloudflareForDev();

/** @type {import('next').NextConfig} */
const nextConfig = {};

export default nextConfig;
