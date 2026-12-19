import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare';

// EdgeOne 部署时跳过 Cloudflare 开发代理(避免在 EdgeOne 构建环境启动 workerd)
const isEdgeOne = process.env.PLATFORM === 'edgeone';

// Syncs wrangler bindings (D1 etc.) into `next dev` so bindings work locally,
// for more information see:
// https://opennext.js/cloudflare/dev
if (!isEdgeOne) {
  initOpenNextCloudflareForDev();
}

/** @type {import('next').NextConfig} */
const nextConfig = {};

export default nextConfig;
