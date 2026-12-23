// profile-storage.mjs — keeps browser storage per gateway profile.
//
// localStorage/sessionStorage belong to the origin, and every profile behind
// gateway.mjs shares one origin. Without this, switching profile would show (and
// for a CV draft, save) one person's data in another's dashboard. On a change of
// user the previous user's keys are stashed and the next user's restored.
//
// A string because the layout inlines it: it must run before any component reads
// storage. Runs per store, so each tab's sessionStorage is swapped on its own load.

export const PROFILE_KEY = "co-profile";

export const SWAP_STORAGE_SOURCE = `function(store,user){
var P=${JSON.stringify(PROFILE_KEY)},S="co-stash:",prev=store.getItem(P);
if(prev===user)return;
if(prev){
var keys=Object.keys(store).filter(function(k){return k!==P&&k.indexOf(S)!==0}),old={};
keys.forEach(function(k){old[k]=store.getItem(k)});
store.setItem(S+prev,JSON.stringify(old));
keys.forEach(function(k){store.removeItem(k)});
var mine=JSON.parse(store.getItem(S+user)||"{}");
store.removeItem(S+user);
Object.keys(mine).forEach(function(k){store.setItem(k,mine[k])});
}
store.setItem(P,user);
}`;

/** @param {string} user */
export const profileStorageScript = (user) =>
  `(function(){var f=${SWAP_STORAGE_SOURCE},u=${JSON.stringify(user).replace(/</g, "\\u003c")};` +
  `try{f(localStorage,u)}catch(e){}try{f(sessionStorage,u)}catch(e){}})();`;
