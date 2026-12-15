// Run fixtures without inheriting cloud credentials or the local .env.
// Keep mock AI enabled: tests inject a deterministic implementation.
export {};
const env:Record<string,string>={NODE_ENV:"test",MARKBOT_MODE:"test",MARKBOT_CONNECTOR_LAB:"false"};
for(const key of ["PATH","Path","SYSTEMROOT","SystemRoot","WINDIR","TEMP","TMP","TMPDIR","HOME","USERPROFILE","APPDATA","LOCALAPPDATA","LANG","LC_ALL","TZ"]){
 const value=process.env[key];if(value!==undefined)env[key]=value;
}
const child=Bun.spawn([process.execPath,"--no-env-file","test"],{env,stdin:"inherit",stdout:"inherit",stderr:"inherit"});
process.exit(await child.exited);
