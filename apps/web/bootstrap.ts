void import("./markbot-web").then(({mountMarkBot})=>mountMarkBot()).catch(error=>{
 console.error("MarkBot startup failed",error);
 const host=document.getElementById("markbot-root");
 if(host)host.textContent="Não foi possível iniciar o MarkBot. Atualize a página para tentar novamente.";
});
