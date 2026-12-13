const $ = id => document.getElementById(id);
const KEYS = { recipes:"mci_recipes", menu:"mci_menu", checks:"mci_checks", backups:"mci_backup_history" };
function readLocal(key, fallback){
  try { const raw=localStorage.getItem(key); return raw===null?fallback:JSON.parse(raw); }
  catch(err){ console.error("No se pudo leer",key,err); return fallback; }
}
let data = {
  recipes: readLocal(KEYS.recipes, []),
  menu: readLocal(KEYS.menu, {}),
  checks: readLocal(KEYS.checks, {})
};
if(!Array.isArray(data.recipes)) data.recipes=[];
if(!data.menu || typeof data.menu!=="object" || Array.isArray(data.menu)) data.menu={};
if(!data.checks || typeof data.checks!=="object" || Array.isArray(data.checks)) data.checks={};
let editingRecipeId = null;
let selectedMenuDay = "Lunes";
let selectedShoppingRecipe = "";
const days = ["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"];
const meals = ["Desayuno","Almuerzo","Cena"];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const id = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now())+Math.random();
const sortRecipesByName = recipes => [...recipes].sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""), "es", {sensitivity:"base", numeric:true}));
cleanMenuAssignments();
// Identificador visible de cada plato (PL-0001). No se reutiliza.
function formatCode(n){return "PL-"+String(n).padStart(4,"0")}
function lastCode(){return data.recipes.reduce((m,r)=>Math.max(m,Number(String(r.code||"").slice(3))||0),Number(localStorage.getItem("mci_lastcode"))||0)}
function assignCodes(){
  let n=lastCode();const used=new Set();
  [...data.recipes].reverse().forEach(r=>{if(!r.code||used.has(r.code))r.code=formatCode(++n);used.add(r.code)});
  localStorage.setItem("mci_lastcode",n);
}
// Acepta 2, 1.5, 1,5, 1/2 y 1 1/2
function parseQty(text){
  const m=String(text).trim().replace(",",".").match(/^(?:(\d+)\s+)?(\d+)\/(\d+)$/);
  if(m)return Number(m[3])?Number(m[1]||0)+m[2]/m[3]:null;
  const n=Number(String(text).trim().replace(",","."));
  return Number.isFinite(n)&&n>=0?n:null;
}
function save(){
  assignCodes();
  cleanMenuAssignments();
  try {
    localStorage.setItem(KEYS.recipes,JSON.stringify(data.recipes));
    localStorage.setItem(KEYS.menu,JSON.stringify(data.menu));
    localStorage.setItem(KEYS.checks,JSON.stringify(data.checks));
    createBackupSnapshot("Guardado automático");
  } catch(err) {
    console.error("Error guardando datos",err);
    toast("No se pudo guardar. Descarga un respaldo y libera espacio del navegador.");
  }
  updateStats();
  if(window.MCI_CLOUD_READY) queueCloudSave();
}
function createBackupSnapshot(reason="Respaldo automático"){
  try {
    const history=readLocal(KEYS.backups,[]);
    const snapshot={createdAt:new Date().toISOString(),reason,recipes:data.recipes,menu:data.menu,checks:data.checks};
    const signature=JSON.stringify([snapshot.recipes,snapshot.menu,snapshot.checks]);
    if(history.length && JSON.stringify([history[0].recipes,history[0].menu,history[0].checks])===signature) return;
    history.unshift(snapshot);
    localStorage.setItem(KEYS.backups,JSON.stringify(history.slice(0,30)));
  } catch(err){ console.error("No se pudo crear respaldo automático",err); }
}
function downloadBackup(){
  const payload={app:"Mi Cocina Inteligente",version:"16",createdAt:new Date().toISOString(),data,history:readLocal(KEYS.backups,[])};
  const blob=new Blob([JSON.stringify(payload,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob); const a=document.createElement("a");
  a.href=url;a.download=`respaldo_mi_cocina_${new Date().toISOString().slice(0,10)}.json`;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function restoreBackupFile(file){
  const reader=new FileReader();
  reader.onload=()=>{try{
    const parsed=JSON.parse(reader.result);const restored=parsed.data||parsed;
    if(!Array.isArray(restored.recipes)) throw Error("El archivo no contiene una lista válida de recetas");
    if(!confirm(`El respaldo contiene ${restored.recipes.length} recetas. Se conservará una copia de seguridad de los datos actuales antes de restaurar. ¿Continuar?`))return;
    createBackupSnapshot("Antes de restaurar respaldo");
    data.recipes=restored.recipes;data.menu=restored.menu||{};data.checks=restored.checks||{};
    localStorage.setItem(KEYS.recipes,JSON.stringify(data.recipes));localStorage.setItem(KEYS.menu,JSON.stringify(data.menu));localStorage.setItem(KEYS.checks,JSON.stringify(data.checks));
    createBackupSnapshot("Respaldo restaurado");ensureWeek();renderRecipes();renderMenu();renderShopping();updateStats();toast("Respaldo restaurado correctamente");
  }catch(err){alert("No se pudo restaurar el archivo: "+err.message);}};
  reader.readAsText(file);
}
function toast(msg){$("toast").textContent=msg;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2200)}
function updateStats(){
  $("recipeCount").textContent=data.recipes.length;
  // Cuenta únicamente asignaciones reales y válidas: una receta debe coincidir
  // con la categoría del espacio donde está programada.
  const validAssignments = new Set();
  Object.entries(data.menu || {}).forEach(([weekStart, week])=>{
    Object.entries(week || {}).forEach(([day, slots])=>{
      meals.forEach(meal=>getSlotRecipes(slots, meal).forEach(recipeId=>{
        const recipe=data.recipes.find(r=>r.id===recipeId);
        if(recipe && recipe.category===meal) validAssignments.add(`${weekStart}|${day}|${meal}|${recipeId}`);
      }));
    });
  });
  $("menuCount").textContent=validAssignments.size;
}
function cleanMenuAssignments(){
  // Limpia menús antiguos que pudieron colocar una receta en una comida incorrecta.
  Object.values(data.menu || {}).forEach(week=>{
    Object.values(week || {}).forEach(slots=>{
      meals.forEach(meal=>{
        const valid=getSlotRecipes(slots,meal).filter(recipeId=>{
          const recipe=data.recipes.find(r=>r.id===recipeId);
          return recipe && recipe.category===meal;
        });
        if(valid.length) slots[meal]=[...new Set(valid)];
        else delete slots[meal];
      });
    });
  });
}
function showView(name){
  document.querySelectorAll(".view").forEach(v=>v.classList.toggle("active",v.id===name));
  document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.view===name));
  if(name==="recipes") renderRecipes();
  if(name==="menu") renderMenu();
  if(name==="shopping") renderShopping();
  window.scrollTo({top:0,behavior:"smooth"});
}
document.querySelectorAll("[data-view]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.view)));
document.querySelectorAll("[data-go]").forEach(b=>b.addEventListener("click",()=>showView(b.dataset.go)));

function parseIngredients(text){
  return text.split(/\n/).map(line=>line.trim()).filter(Boolean).map(line=>{
    line=line.replace(/^(?:[-•*]|\d+[.)])\s*/,"");
    const parts=line.split(/\s+-\s+/);
    return {name:(parts[0]||line).trim(),qty:parseQty(parts[1]||0)||0,unit:(parts[2]||"").trim()};
  });
}
function ingredientText(items){return (items||[]).map(x=>`${x.name} - ${x.qty||0} - ${x.unit||""}`).join("\n")}
function openRecipeForm(recipe=null){
  editingRecipeId=recipe?.id||null;
  $("recipeFormTitle").textContent=recipe?"Editar receta":"Agregar receta";
  $("rName").value=recipe?.name||"";
  $("rCategory").value=recipe?.category||"Almuerzo";
  $("rServings").value=recipe?.servings||2;
  $("rTime").value=recipe?.time||"";
  $("rUrl").value=recipe?.url||"";
  $("rImage").value=recipe?.image||ytThumb(recipe?.url);
  $("rIngredients").value=ingredientText(recipe?.ingredients);
  $("rSteps").value=recipe?.steps||"";
  $("recipeFormWrap").classList.remove("hidden");
  $("recipeFormWrap").scrollIntoView({behavior:"smooth"});
}
$("newRecipeBtn").addEventListener("click",()=>openRecipeForm());
$("cancelRecipe").addEventListener("click",()=>{$("recipeFormWrap").classList.add("hidden");editingRecipeId=null});
$("recipeForm").addEventListener("submit",e=>{
  e.preventDefault();
  const recipe={id:editingRecipeId||id(),code:data.recipes.find(r=>r.id===editingRecipeId)?.code,name:$("rName").value.trim(),category:$("rCategory").value,servings:Number($("rServings").value),time:Number($("rTime").value)||0,url:$("rUrl").value.trim(),image:$("rImage").value.trim(),ingredients:parseIngredients($("rIngredients").value),steps:$("rSteps").value.trim(),updatedAt:new Date().toISOString()};
  const index=data.recipes.findIndex(r=>r.id===recipe.id);
  if(index>=0)data.recipes[index]=recipe;else data.recipes.unshift(recipe);
  save();ensureWeek();renderRecipes();renderMenu();renderShopping();$("recipeFormWrap").classList.add("hidden");$("recipeForm").reset();$("rUrl").value="";$("tkUrl").value="";editingRecipeId=null;toast("Receta guardada");
});
function renderRecipes(){
  const term=$("recipeSearch").value.toLowerCase(), filter=$("recipeFilter").value;
  const list=sortRecipesByName(data.recipes.filter(r=>(!filter||r.category===filter)&&(`${r.code} ${r.name} ${r.ingredients.map(i=>i.name).join(" ")}`).toLowerCase().includes(term)));
  $("recipeList").innerHTML=list.length?list.map(r=>`<article class="recipe-card"><div class="card-photo">${recipeImage(r)}<span class="tag">${esc(r.category)}</span></div><div class="card-body"><small class="muted">${esc(r.code||"")}</small><h3>${esc(r.name)}</h3><div class="recipe-meta">👥 ${r.servings} porciones · ⏱️ ${r.time||"—"} min</div><details class="recipe-ingredient-preview"><summary>Ver ingredientes</summary>${(r.ingredients||[]).length?`<ul>${r.ingredients.map(i=>`<li>${esc(i.name)}${i.qty?` — ${fmt(i.qty)} ${esc(i.unit||"")}`:""}</li>`).join("")}</ul>`:`<p>Sin ingredientes registrados</p>`}</details>${r.steps?`<details class="recipe-steps"><summary>Ver preparación</summary><ul>${formatSteps(r.steps).map(step=>`<li>${esc(step)}</li>`).join("")}</ul></details>`:""}<div class="card-actions">${r.url?`<button class="text-btn" data-open="${esc(r.id)}">▶ Ver video</button>`:""}<button class="text-btn" data-edit="${esc(r.id)}">Editar</button><button class="text-btn" data-delete-recipe="${esc(r.id)}">Eliminar</button></div></div></article>`).join(""):`<div class="empty">Aún no tienes recetas guardadas. Agrega la primera para empezar. 🍲</div>`;
  document.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>openRecipeForm(data.recipes.find(r=>r.id===b.dataset.edit)));
  document.querySelectorAll("[data-delete-recipe]").forEach(b=>b.onclick=()=>{if(confirm("¿Eliminar esta receta?")){data.recipes=data.recipes.filter(r=>r.id!==b.dataset.deleteRecipe);deleteCloudRecipe(b.dataset.deleteRecipe);save();renderRecipes();renderMenu();renderShopping();toast("Receta eliminada");}});
  document.querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>{const r=data.recipes.find(x=>x.id===b.dataset.open);if(r?.url)window.open(r.url,"_blank","noopener");});
}
$("recipeSearch").addEventListener("input",renderRecipes);$("recipeFilter").addEventListener("change",renderRecipes);

function mondayISO(){
  const d=new Date();const day=(d.getDay()+6)%7;d.setDate(d.getDate()-day);return d.toISOString().slice(0,10);
}
$("weekStart").value=mondayISO();
function recipeEmoji(category){
  return ({Desayuno:"🍳",Almuerzo:"🍲",Cena:"🥗",Postre:"🍰",Otro:"🍽️"})[category]||"🍽️";
}
const realDishPhotos={
  Desayuno:"https://images.unsplash.com/photo-1533089860892-a7c6f0a88666?auto=format&fit=crop&w=900&q=85",
  Almuerzo:"https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=85",
  Cena:"https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=900&q=85",
  Postre:"https://images.unsplash.com/photo-1563729784474-d77dbb933a9e?auto=format&fit=crop&w=900&q=85",
  Otro:"https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=85"
};
// Miniatura del video de YouTube como foto del plato
function ytThumb(url){
  const m=String(url||"").match(/(?:youtu\.be\/|youtube\.com\/(?:shorts\/|watch\?(?:.*&)?v=))([\w-]{11})/);
  return m?`https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`:"";
}
function recipeImage(recipe){
  const fallback=realDishPhotos[recipe?.category]||realDishPhotos.Otro;
  const src=recipe?.image||ytThumb(recipe?.url)||`https://loremflickr.com/900/650/${encodeURIComponent(recipe?.name||"plato de comida")},food`;
  return `<img src="${esc(src)}" alt="${esc(recipe?.name||"Plato preparado")}" loading="lazy" onerror="this.onerror=null;this.src='${fallback}'">`;
}
function formatSteps(text){return String(text||"").split(/\n+/).map(x=>x.trim().replace(/^(?:(?:paso\s*)?\d+[.)-]|[-•*])\s*/i,"").trim()).filter(Boolean)}
function getSlotRecipes(slots,meal){
  const value=slots?.[meal];
  if(!value)return [];
  return (Array.isArray(value)?value:[value]).filter(Boolean);
}
function renderMenu(){
  const start=$("weekStart").value||mondayISO();
  const date=new Date(start+"T12:00:00");
  const dayIndex=days.indexOf(selectedMenuDay);
  date.setDate(date.getDate()+Math.max(0,dayIndex));
  const dateLabel=date.toLocaleDateString("es-CO",{weekday:"long",day:"numeric",month:"long"});
  const slots=data.menu[start]?.[selectedMenuDay]||{};
  $("dayPicker").innerHTML=days.map((day,i)=>{
    const d=new Date(start+"T12:00:00");d.setDate(d.getDate()+i);
    const count=meals.reduce((n,m)=>n+getSlotRecipes(data.menu[start]?.[day],m).length,0);
    return `<button class="day-tab ${day===selectedMenuDay?"active":""}" data-select-day="${day}">
      <span>${day.slice(0,3)}</span><b>${d.getDate()}</b><small>${count?`${count} ${count===1?"receta":"recetas"}`:"Sin plan"}</small>
    </button>`;
  }).join("");
  document.querySelectorAll("[data-select-day]").forEach(b=>b.onclick=()=>{selectedMenuDay=b.dataset.selectDay;renderMenu();renderShopping()});
  $("weeklyMenu").innerHTML=`
    <div class="selected-day-heading">
      <div><span class="eyebrow">TU PLAN DEL DÍA</span><h2>${selectedMenuDay}</h2><p>${dateLabel}</p></div>
      <span class="day-illustration">🌿</span>
    </div>
    <div class="meal-sections">${meals.map(meal=>{
      const ids=getSlotRecipes(slots,meal);
      const available=sortRecipesByName(data.recipes.filter(r=>r.category===meal));
      const options=available.map(r=>`<option value="${esc(r.id)}">${esc(r.name)}</option>`).join("");
      return `<section class="meal-section">
        <div class="meal-section-head"><div><span class="meal-icon">${meal==="Desayuno"?"🌞":meal==="Almuerzo"?"🍛":"🌙"}</span><div><h3>${meal}</h3><small>${ids.length?`${ids.length} ${ids.length===1?"receta seleccionada":"recetas seleccionadas"}`:"Añade tus recetas favoritas"}</small></div></div>
          <div class="add-recipe-control"><select data-add-meal="${meal}" aria-label="Elegir receta para ${meal}"><option value="">＋ Agregar receta</option>${options}</select></div>
        </div>
        ${ids.length?`<div class="menu-recipe-grid">${ids.map(recipeId=>{
          const r=data.recipes.find(x=>x.id===recipeId);
          if(!r)return "";
          return `<article class="menu-recipe-card">
            <input class="photo-file-input" type="file" accept="image/*" data-photo-file="${esc(r.id)}" hidden>
            <div class="menu-recipe-photo ${r.image?"has-photo":""}">
              ${recipeImage(r)}
              <div class="photo-fallback">${recipeEmoji(r.category)}</div>
              <span class="photo-category">${esc(r.category||"Receta")}</span>
            </div>
            <div class="menu-recipe-info"><h4>${esc(r.name)}</h4><p>⏱ ${r.time||"—"} min <span>·</span> 👥 ${r.servings||1} porciones</p>
              <details class="recipe-steps menu-steps"><summary>Ver preparación</summary><ul>${formatSteps(r.steps).map(step=>`<li>${esc(step)}</li>`).join("")||"<li>Agrega los pasos en Mis recetas.</li>"}</ul></details><div class="menu-card-actions"><button class="text-btn" data-change-photo="${esc(r.id)}">📷 Cambiar foto</button>${r.url?`<button class="text-btn" data-menu-video="${esc(r.id)}">▶ Ver receta</button>`:""}<button class="text-btn" data-menu-edit="${esc(r.id)}">Editar</button><button class="text-btn danger" data-menu-delete="${esc(r.id)}">Eliminar</button><button class="remove-menu-btn" data-remove-day="${selectedMenuDay}" data-remove-meal="${meal}" data-remove-id="${esc(r.id)}" aria-label="Quitar ${esc(r.name)}">Quitar ×</button></div>
            </div>
          </article>`;
        }).join("")}</div>`:`<div class="meal-empty"><span>${meal==="Desayuno"?"🥞":meal==="Almuerzo"?"🥘":"🥣"}</span><p>Aún no has agregado recetas para ${meal.toLowerCase()}.</p><small>Usa el botón “Agregar receta” para elegir entre las que tienes guardadas.</small></div>`}
      </section>`;
    }).join("")}</div>`;
  document.querySelectorAll("[data-add-meal]").forEach(s=>s.onchange=()=>{
    if(!s.value)return;
    data.menu[start]??={};data.menu[start][selectedMenuDay]??={};
    const current=getSlotRecipes(data.menu[start][selectedMenuDay],s.dataset.addMeal);
    if(!current.includes(s.value))current.push(s.value);
    data.menu[start][selectedMenuDay][s.dataset.addMeal]=current;
    save();renderMenu();renderShopping();toast("Receta agregada al menú");
  });
  document.querySelectorAll("[data-remove-day]").forEach(b=>b.onclick=()=>{
    const current=getSlotRecipes(data.menu[start]?.[b.dataset.removeDay],b.dataset.removeMeal);
    const remaining=current.filter(x=>x!==b.dataset.removeId);
    if(remaining.length)data.menu[start][b.dataset.removeDay][b.dataset.removeMeal]=remaining;
    else delete data.menu[start][b.dataset.removeDay][b.dataset.removeMeal];
    save();renderMenu();renderShopping();toast("Receta retirada del menú");
  });
  document.querySelectorAll("[data-change-photo]").forEach(b=>b.onclick=()=>{
    const input=document.querySelector(`[data-photo-file="${b.dataset.changePhoto}"]`);
    input?.click();
  });
  document.querySelectorAll("[data-photo-file]").forEach(input=>input.onchange=()=>{
    const file=input.files?.[0]; if(!file)return;
    if(!file.type.startsWith("image/")){toast("Selecciona un archivo de imagen");return;}
    const reader=new FileReader();
    reader.onload=()=>{
      const img=new Image();
      img.onload=()=>{
        const max=1000,scale=Math.min(1,max/Math.max(img.width,img.height));
        const canvas=document.createElement("canvas");canvas.width=Math.round(img.width*scale);canvas.height=Math.round(img.height*scale);
        canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
        const recipe=data.recipes.find(r=>r.id===input.dataset.photoFile);
        if(recipe){recipe.image=canvas.toDataURL("image/jpeg",.82);save();renderRecipes();renderMenu();renderShopping();toast("Foto del plato actualizada");}
      };
      img.src=reader.result;
    };
    reader.readAsDataURL(file);
  });
  document.querySelectorAll("[data-menu-edit]").forEach(b=>b.onclick=()=>{showView("recipes");openRecipeForm(data.recipes.find(r=>r.id===b.dataset.menuEdit))});
  document.querySelectorAll("[data-menu-delete]").forEach(b=>b.onclick=()=>{
    if(!confirm("¿Eliminar esta receta de todo el programa?"))return;
    data.recipes=data.recipes.filter(r=>r.id!==b.dataset.menuDelete);deleteCloudRecipe(b.dataset.menuDelete);save();renderRecipes();renderMenu();renderShopping();toast("Receta eliminada");
  });
  document.querySelectorAll("[data-menu-video]").forEach(b=>b.onclick=()=>{
    const r=data.recipes.find(x=>x.id===b.dataset.menuVideo);if(r?.url)window.open(r.url,"_blank","noopener");
  });
  $("menuNotice").textContent=data.recipes.length
    ?"Elige un día y agrega o quita tantas recetas como quieras. Las opciones salen de «Mis recetas»."
    :"Primero agrega recetas en «Mis recetas» para poder armar tu menú.";
}
function generateWeek(start, announce=false){
  if(!data.recipes.length){if(announce)toast("Primero guarda al menos una receta en Mis recetas");return false;}
  if(data.menu[start] && days.every(day=>data.menu[start][day])) return true;
  data.menu[start]={};
  const usedByMeal={Desayuno:new Set(),Almuerzo:new Set(),Cena:new Set()};
  days.forEach((day,dayIndex)=>{
    data.menu[start][day]={};
    meals.forEach(meal=>{
      // Solo se programan recetas cuya categoría coincide exactamente con el momento.
      const pool=sortRecipesByName(data.recipes.filter(r=>r.category===meal));
      const fresh=pool.filter(r=>!usedByMeal[meal].has(r.id));
      const candidates=fresh.length?fresh:pool;
      const chosen=candidates.length?candidates[dayIndex%candidates.length]:null;
      data.menu[start][day][meal]=chosen?[chosen.id]:[];
      if(chosen)usedByMeal[meal].add(chosen.id);
    });
  });
  save();
  if(announce)toast("Menú semanal generado automáticamente");
  return true;
}
function shiftWeek(amount){
  const d=new Date(($('weekStart').value||mondayISO())+"T12:00:00");
  d.setDate(d.getDate()+amount*7);
  $('weekStart').value=toISODate(d);
  ensureWeek();renderMenu();renderShopping();
}
function toISODate(d){const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");return `${y}-${m}-${day}`}
function ensureWeek(){const start=$("weekStart").value||mondayISO();if(!data.menu[start])generateWeek(start,false)}
$("weekStart").addEventListener("change",()=>{ensureWeek();renderMenu();renderShopping()});
$("prevWeek").addEventListener("click",()=>shiftWeek(-1));
$("nextWeek").addEventListener("click",()=>shiftWeek(1));
$("peopleCount").addEventListener("change",()=>{renderShopping()});
function renderShopping(){
  const start=$("weekStart").value||mondayISO();
  const day=selectedMenuDay;
  const slots=data.menu[start]?.[day]||{};
  const assigned=meals.flatMap(meal=>getSlotRecipes(slots,meal).map(recipeId=>({meal,id:recipeId,recipe:data.recipes.find(r=>r.id===recipeId)}))).filter(x=>x.recipe);
  const selector=$("shoppingDish");
  if(selector){
    const previous=selectedShoppingRecipe||"all";
    selector.innerHTML=`<option value="all">Todos los platos del día (${assigned.length})</option>`+
      assigned.map(x=>`<option value="${esc(x.id)}">${esc(x.recipe.name)} · ${x.meal}</option>`).join("");
    selectedShoppingRecipe=assigned.some(x=>x.id===previous)?previous:"all";
    selector.value=selectedShoppingRecipe;
    selector.disabled=!assigned.length;
  }
  const visible=selectedShoppingRecipe==="all"?assigned:assigned.filter(x=>x.id===selectedShoppingRecipe);
  let total=0, done=0;
  const cards=visible.map(({meal,id,recipe})=>{
    const factor=Math.max(1,Number($("peopleCount").value)||1)/(recipe.servings||1);
    const checkKey=`${start}|${day}|${recipe.id}`;
    data.checks[checkKey]??={};
    const rows=(recipe.ingredients||[]).map((item,index)=>{
      const key=`${index}|${item.name.toLowerCase()}|${(item.unit||"").toLowerCase()}`;
      return {name:item.name,unit:item.unit,qty:(Number(item.qty)||0)*factor,key,checked:!!data.checks[checkKey][key]};
    });
    total+=rows.length; done+=rows.filter(x=>x.checked).length;
    return `<section class="dish-shopping-group"><div class="dish-ingredient-heading"><b>${esc(recipe.name)}</b><small>${meal} · ${recipe.servings||1} porciones base</small></div>`+
      (rows.length?rows.map(x=>`<label class="list-row shopping-item ${x.checked?"is-checked":""}"><input type="checkbox" data-ingredient-check="${esc(x.key)}" data-check-recipe="${esc(recipe.id)}" ${x.checked?"checked":""}><div><b>${esc(x.name)}</b><small>Necesitas ${fmt(x.qty)} ${esc(x.unit||"")}</small></div><span class="ingredient-status">${x.checked?"✓ Ya lo tengo":"Pendiente"}</span></label>`).join(""):`<div class="empty">Este plato todavía no tiene ingredientes. Agrégalos en Mis recetas.</div>`)+"</section>";
  }).join("");
  $("shoppingDate").textContent=`${day} · ${new Date(start+"T12:00:00").toLocaleDateString("es-CO",{month:"long",day:"numeric"})}`;
  $("shoppingProgress").textContent=visible.length?`${done} de ${total} ingredientes listos · ${visible.length} ${visible.length===1?"plato":"platos"}`:"No hay platos asignados para este día";
  $("shoppingList").innerHTML=visible.length?cards:`<div class="empty">${data.recipes.length?`No hay platos asignados para ${day}. Ve al menú semanal y agrega tus recetas.`:"Primero guarda tus recetas para poder organizar las preparaciones."}</div>`;
  document.querySelectorAll("[data-ingredient-check]").forEach(input=>input.addEventListener("change",()=>{
    const key=`${start}|${day}|${input.dataset.checkRecipe}`;
    data.checks[key]??={};data.checks[key][input.dataset.ingredientCheck]=input.checked;save();renderShopping();
  }));
}
$("shoppingDish").addEventListener("change",()=>{selectedShoppingRecipe=$("shoppingDish").value;renderShopping()});
function fmt(n){return Number(n.toFixed(2)).toLocaleString("es-CO")}
$("refreshShopping").addEventListener("click",renderShopping);

let cloudClient=null, cloudUser=null, cloudSaveTimer=null;
window.MCI_CLOUD_READY=false;
function setAuthMessage(message){const el=$("authMessage");if(el)el.textContent=message||"";}
function recipeToRow(r){return {id:String(r.id),codigo:r.code||null,nombre:r.name||"",categoria:r.category||"Otro",porciones:Number(r.servings)||1,tiempo_preparacion:Number(r.time)||0,enlace_video:r.url||null,imagen:r.image||null,ingredientes:r.ingredients||[],preparacion:r.steps||"",actualizado_en:r.updatedAt||new Date().toISOString()};}
function rowToRecipe(r){return {id:String(r.id),code:r.codigo||"",name:r.nombre||"",category:r.categoria||"Otro",servings:Number(r.porciones)||1,time:Number(r.tiempo_preparacion)||0,url:r.enlace_video||"",image:r.imagen||"",ingredients:Array.isArray(r.ingredientes)?r.ingredientes:[],steps:r.preparacion||"",updatedAt:r.actualizado_en||new Date().toISOString()};}
async function loadCloudData(){
  const [rr,mr,cr]=await Promise.all([
    cloudClient.from("recetas").select("*"),
    cloudClient.from("menu_semanal").select("*"),
    cloudClient.from("ingredientes_marcados").select("*").eq("id","global").maybeSingle()
  ]);
  if(rr.error)throw rr.error;if(mr.error)throw mr.error;if(cr.error)throw cr.error;
  const remote=(rr.data||[]).map(rowToRecipe);
  createBackupSnapshot("Antes de cargar datos de Supabase");
  data.recipes=mergeRecipes(data.recipes,remote);
  (mr.data||[]).forEach(row=>{if(row.semana)data.menu[row.semana]=row.contenido||{};});
  if(cr.data?.contenido && typeof cr.data.contenido==="object")data.checks={...cr.data.contenido,...data.checks};
  localStorage.setItem(KEYS.recipes,JSON.stringify(data.recipes));
  localStorage.setItem(KEYS.menu,JSON.stringify(data.menu));
  localStorage.setItem(KEYS.checks,JSON.stringify(data.checks));
  ensureWeek();updateStats();renderRecipes();renderMenu();renderShopping();
  await saveCloudNow();
}
async function saveCloudNow(){
  if(!cloudClient||!cloudUser)return;
  const recipes=data.recipes.map(recipeToRow);
  if(recipes.length){const r=await cloudClient.from("recetas").upsert(recipes,{onConflict:"id"});if(r.error)throw r.error;}
  const menus=Object.entries(data.menu||{}).filter(([week])=>/^\d{4}-\d{2}-\d{2}$/.test(week)).map(([week,content])=>({semana:week,contenido:content,actualizado_en:new Date().toISOString()}));
  if(menus.length){const r=await cloudClient.from("menu_semanal").upsert(menus,{onConflict:"semana"});if(r.error)throw r.error;}
  const c=await cloudClient.from("ingredientes_marcados").upsert({id:"global",contenido:data.checks,actualizado_en:new Date().toISOString()},{onConflict:"id"});if(c.error)throw c.error;
}
function queueCloudSave(){clearTimeout(cloudSaveTimer);cloudSaveTimer=setTimeout(()=>saveCloudNow().then(()=>{$("storageStatus").textContent="Nube sincronizada";}).catch(err=>{console.error("Supabase save",err);$("storageStatus").textContent="Error al sincronizar";toast("No se pudo guardar en la nube. Tus datos locales siguen conservados.");}),700);}
async function deleteCloudRecipe(recipeId){if(!cloudClient||!cloudUser)return;const {error}=await cloudClient.from("recetas").delete().eq("id",String(recipeId));if(error)console.error("No se pudo eliminar receta en nube",error);}
async function initStorageStatus(){
  const gate=$("authGate"), shell=document.querySelector(".app-shell"), logout=$("logoutBtn");
  try{
    if(!window.supabase||!window.MCI_SUPABASE_URL||!window.MCI_SUPABASE_KEY)throw Error("Falta la configuración de Supabase");
    cloudClient=window.supabase.createClient(window.MCI_SUPABASE_URL,window.MCI_SUPABASE_KEY);
    const {data:sessionData,error}=await cloudClient.auth.getSession();if(error)throw error;
    async function enter(user){cloudUser=user;window.MCI_CLOUD_READY=true;gate.classList.add("hidden");shell.classList.remove("hidden");logout.classList.remove("hidden");$("storageStatus").textContent="Conectando con la nube…";await loadCloudData();$("storageStatus").textContent="Nube sincronizada · "+(user.email||"Cuenta familiar");}
    if(sessionData.session)await enter(sessionData.session.user);else{shell.classList.add("hidden");gate.classList.remove("hidden");$("storageStatus").textContent="Esperando inicio de sesión";}
    $("loginForm").addEventListener("submit",async e=>{e.preventDefault();const btn=e.currentTarget.querySelector("button[type=submit]");btn.disabled=true;setAuthMessage("Verificando cuenta…");const {data,error}=await cloudClient.auth.signInWithPassword({email:$("loginEmail").value.trim(),password:$("loginPassword").value});btn.disabled=false;if(error){setAuthMessage("No se pudo iniciar sesión. Revisa el correo y la contraseña.");return;}try{await enter(data.user);}catch(err){console.error(err);setAuthMessage("La cuenta inició sesión, pero no se pudieron cargar los datos. Revisa las tablas y permisos.");}});
    logout.addEventListener("click",async()=>{await cloudClient.auth.signOut();window.MCI_CLOUD_READY=false;cloudUser=null;shell.classList.add("hidden");gate.classList.remove("hidden");logout.classList.add("hidden");setAuthMessage("Sesión cerrada.");});
    cloudClient.auth.onAuthStateChange((_event,session)=>{if(!session){window.MCI_CLOUD_READY=false;cloudUser=null;}});
  }catch(err){console.error("Supabase init",err);$("storageStatus").textContent="Error de configuración";gate.classList.remove("hidden");setAuthMessage(err.message||"No se pudo conectar con Supabase.");}
}
function mergeRecipes(localRows,remoteRows){
  const byId=new Map();
  [...(Array.isArray(remoteRows)?remoteRows:[]),...(Array.isArray(localRows)?localRows:[])].forEach(r=>{
    if(!r||typeof r!=="object")return;
    const key=String(r.id||r.code||r.name||"");if(!key)return;
    const previous=byId.get(key);
    const a=Date.parse(previous?.updatedAt||0)||0,b=Date.parse(r.updatedAt||0)||0;
    if(!previous||b>=a)byId.set(key,r);
  });
  return [...byId.values()];
}
async function syncSheets(){
  try{
    const [recipes,menu]=await Promise.all(["RECETAS","MENU_SEMANAL"].map(t=>fetch("/api/"+t).then(r=>{if(!r.ok)throw Error();return r.json()})));
    createBackupSnapshot("Antes de sincronizar con Google Sheets");
    // Nunca reemplazar una lista local por una respuesta remota vacía o más pequeña: combinar por ID.
    data.recipes=mergeRecipes(data.recipes,recipes);
    if(menu.length && menu[0]?.value && typeof menu[0].value==="object") data.menu={...menu[0].value,...data.menu};
    save();ensureWeek();renderRecipes();renderMenu();renderShopping();
  }catch(err){console.error(err);toast("No se pudo sincronizar. Tus datos locales se conservaron.");}
}
async function pushSheets(){
  const status=await fetch("/api/health").then(r=>r.json()).catch(()=>({storage:"local-browser"}));
  if(status.storage!=="google-sheets")return;
  try{
    await Promise.all([
      fetch("/api/RECETAS",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({rows:data.recipes})}),
      fetch("/api/MENU_SEMANAL",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({rows:[{id:"menu",value:data.menu}]})})
    ]);
  }catch{toast("No se pudo guardar en Google Sheets");}
}
const originalSave=save;
save=function(){originalSave();pushSheets();};
// Herramientas de respaldo visibles en la sección Mis recetas.
const backupBtn=$("backupDownloadBtn"), restoreBtn=$("backupRestoreBtn"), restoreInput=$("backupRestoreInput");
if(backupBtn)backupBtn.addEventListener("click",downloadBackup);
if(restoreBtn && restoreInput)restoreBtn.addEventListener("click",()=>restoreInput.click());
if(restoreInput)restoreInput.addEventListener("change",()=>{if(restoreInput.files?.[0])restoreBackupFile(restoreInput.files[0]);restoreInput.value="";});
createBackupSnapshot("Inicio de versión 16");
ensureWeek();updateStats();renderRecipes();renderMenu();renderShopping();initStorageStatus();

if("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("/sw.js").catch(()=>{}));
