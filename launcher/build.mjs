// node build.mjs: bundles browser/tenant.js into ../site/assets/tenant-launch.js (window.TenantLaunch), one IIFE for the browser
import path from 'node:path'
import { build } from 'esbuild'
await build({
  entryPoints: ['browser/tenant.js'], outfile: '../site/assets/tenant-launch.js', bundle: true, minify: true, format: 'iife', target: 'es2020', platform: 'browser',
  banner: { js: 'globalThis.process=globalThis.process||{env:{},browser:true,version:"",versions:{},platform:"browser",nextTick:(f,...a)=>queueMicrotask(()=>f(...a))};' },
  define: { global: 'globalThis', 'process.env.NODE_ENV': '"production"' }, inject: ['browser/shim.js'], alias: { util: path.resolve('browser/util-shim.js') }, logLevel: 'info',
})
