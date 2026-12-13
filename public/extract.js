$("extractBtn").onclick=async()=>{
  const url=$("tkUrl").value.trim(), file=null, btn=$("extractBtn"), msg=$("tkMsg");
  if(!url){msg.textContent="Pega primero el enlace del video.";return}
  if(file&&file.size>14e6){msg.textContent="El video supera 14 MB. Usa uno más corto o de menor calidad.";return}
  btn.disabled=true;msg.textContent="Extrayendo la receta, puede tardar un minuto…";
  try{
    const body={url,texto:""};
    if(file){
      body.mime=file.type||"video/mp4";
      body.video=await new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result.split(",")[1]);f.onerror=no;f.readAsDataURL(file)});
    }
    const res=await fetch("/api/extraer",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
    const r=await res.json();
    if(!res.ok)throw Error(r.error);
    // Mismo enlace, o mismo nombre y tipo: se actualiza en vez de duplicar
    const old=data.recipes.find(x=>x.url===url)||data.recipes.find(x=>norm(x.name)===norm(r.name)&&x.category===r.category);
    const found={name:r.name,category:r.category,servings:r.servings,time:r.time,ingredients:r.ingredients,steps:r.steps.join("\n")};
    const merged={...old,url};
    Object.entries(found).forEach(([k,v])=>{if(v&&v.length!==0)merged[k]=v});
    openRecipeForm(merged);
    msg.textContent=(old?`Ya existe como ${old.code}: al guardar se actualiza. `:"")+(r.soloDescripcion?"Leí solo la descripción del video. ":"")+"Revisa los datos y pulsa Guardar receta.";
  }catch(e){msg.textContent=e.message==="Failed to fetch"?"El programa no está respondiendo. Revisa que la ventana negra siga abierta con npm start.":e.message}
  finally{btn.disabled=false}
};
