/** @type {import('next').NextConfig} */
const config={
 serverExternalPackages:["baileys","pg","ioredis","bullmq","@electric-sql/pglite","pino"],
 outputFileTracingIncludes:{"/":["./public/markbot-shell.html"]},
};
export default config;
