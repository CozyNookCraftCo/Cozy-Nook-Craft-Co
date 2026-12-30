/* Loaded first by every Inn room: knows which guest is checked in, and tells the
   front desk when a room is finished. Rooms are only for checked-in guests. */
(function(){
  var g = null;
  try { g = JSON.parse(localStorage.getItem('inn-guest')); } catch(e){}
  if(!g || !g.name || !g.code){ location.replace('/cozy-nook-inn.html'); g = {id:'none', name:'friend'}; }
  window.INN = {
    name: String(g.name).replace(/[<>&"'`\\]/g, ''),
    id: String(g.id || 'none'),
    done: function(room){
      fetch('/api/inn', {method:'POST', keepalive:true, headers:{'content-type':'application/json'},
        body: JSON.stringify({name:g.name, code:g.code, action:'done', room:room})}).catch(function(){});
    }
  };
  document.addEventListener('DOMContentLoaded', function(){
    document.querySelectorAll('[data-guest]').forEach(function(e){ e.textContent = window.INN.name; });
  });
})();
