const $ = id => document.getElementById(id);
const toast = msg => { $("toast").textContent=msg; $("toast").classList.add("show"); setTimeout(()=>$("toast").classList.remove("show"),2300); };
async function api(url, options={}) {
  const res=await fetch(url,{credentials:"same-origin",headers:{"Content-Type":"application/json",...(options.headers||{})},...options});
  const data=await res.json().catch(()=>({error:"Unexpected server response"}));
  if(!res.ok) throw new Error(data.error||"Request failed");
  return data;
}
function showTab(name){
  document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.tab===name));
  $("admin").hidden=name!=="admin"; $("user").hidden=name!=="user";
}
document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click",()=>showTab(b.dataset.tab)));
function deviceId(){
  let id=localStorage.getItem("itz_device_id");
  if(!id){id="DEV-"+crypto.randomUUID().replaceAll("-","").slice(0,20).toUpperCase();localStorage.setItem("itz_device_id",id)}
  return id;
}
$("deviceId").value=deviceId();
$("copyDevice").onclick=async()=>{await navigator.clipboard.writeText($("deviceId").value);toast("Device ID copied");};

async function loadDashboard(){
  const [stats,licenses]=await Promise.all([api("/api/admin/stats"),api("/api/admin/licenses")]);
  $("total").textContent=stats.total;$("active").textContent=stats.active;$("expired").textContent=stats.expired;$("bound").textContent=stats.bound;
  $("keys").innerHTML="";
  licenses.forEach(k=>{
    const tr=document.createElement("tr");
    const status=k.status;
    tr.innerHTML=`<td><code></code></td><td>${k.durationDays} days</td><td>${new Date(k.expiresAt).toLocaleString()}</td><td><span class="pill ${status}">${status.toUpperCase()}</span></td><td>${k.deviceBound?"BOUND":"FREE"}</td><td>${status==="active"?`<button class="smallbtn" data-revoke="${k.id}">REVOKE</button>`:"—"}</td>`;
    tr.querySelector("code").textContent=k.key;
    $("keys").appendChild(tr);
  });
  document.querySelectorAll("[data-revoke]").forEach(btn=>btn.onclick=async()=>{
    if(!confirm("Revoke this key?"))return;
    try{await api(`/api/admin/licenses/${btn.dataset.revoke}/revoke`,{method:"POST",body:"{}"});await loadDashboard();toast("Key revoked");}catch(e){toast(e.message)}
  });
}
async function checkAdmin(){
  try{await api("/api/admin/me");$("adminLogin").hidden=true;$("dashboard").hidden=false;await loadDashboard();}
  catch{$("adminLogin").hidden=false;$("dashboard").hidden=true;}
}
$("adminForm").onsubmit=async e=>{
  e.preventDefault();
  try{await api("/api/admin/login",{method:"POST",body:JSON.stringify({username:$("adminUser").value,password:$("adminPass").value})});$("adminPass").value="";await checkAdmin();toast("Welcome, admin");}
  catch(err){toast(err.message)}
};
$("logout").onclick=async()=>{await api("/api/admin/logout",{method:"POST",body:"{}"});await checkAdmin();toast("Logged out");};
$("generate").onclick=async()=>{
  try{const data=await api("/api/admin/licenses",{method:"POST",body:JSON.stringify({days:Number($("duration").value)})});$("newKeyText").textContent=data.license.key;$("newKey").hidden=false;await loadDashboard();toast("New key generated");}
  catch(e){toast(e.message)}
};
$("copyNew").onclick=async()=>{await navigator.clipboard.writeText($("newKeyText").textContent);toast("Key copied");};
$("refresh").onclick=()=>loadDashboard().catch(e=>toast(e.message));
$("passwordForm").onsubmit=async e=>{
  e.preventDefault();
  try{await api("/api/admin/password",{method:"POST",body:JSON.stringify({password:$("newPassword").value})});$("newPassword").value="";toast("Password updated");}
  catch(err){toast(err.message)}
};
$("userForm").onsubmit=async e=>{
  e.preventDefault();const box=$("userResult");box.hidden=false;box.className="notice";box.textContent="Checking license…";
  try{const data=await api("/api/user/login",{method:"POST",body:JSON.stringify({key:$("licenseKey").value,deviceId:$("deviceId").value})});box.textContent=`${data.message} Expires: ${new Date(data.expiresAt).toLocaleString()}`;}
  catch(err){box.className="notice error";box.textContent=err.message;}
};
checkAdmin();
