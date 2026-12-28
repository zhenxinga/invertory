import {defineConfig} from 'vite';
import path from 'node:path';
export default defineConfig({
  resolve:{alias:[{find:/^@lark-apaas\/client-toolkit\/.+$/,replacement:path.resolve('local-client.tsx')},{find:'@',replacement:path.resolve('client/src')},{find:'@client',replacement:path.resolve('client')},{find:'@shared',replacement:path.resolve('shared')}]},
  esbuild:{jsx:'automatic'},
  define:{'process.env.CLIENT_BASE_PATH':JSON.stringify('/')},
  server:{host:'127.0.0.1',port:8080,strictPort:true,proxy:{'/api':'http://127.0.0.1:8082'}}
});
