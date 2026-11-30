// The script injected into the <head> of a served custom game (/play/<id>): score bridge plus the end-of-game overlay.
//
// mode 'app'  : the overlay the page has always had (coin-priced Play Again and a Back to Home link, both riddleverse:// links that
//               only work inside the app's Chrome Custom Tab). Output is unchanged.
// mode 'web'  : used for people who arrived from a shared link with no app (GAME_END_CTA_ENABLED): play again (free reload),
//               play another game (the free /play catalogue), create your own (the Play install link, counted and carrying the
//               game id as the Play referrer) and a report link. No riddleverse:// link, nothing that is a dead end outside the app.
import { jsLiteral } from '../utils/jsLiteral.js';
import { publicUserId } from '../utils/publicIdentity.js';
import { isGameId, installRedirectPath, reportRedirectPath, shareChannel } from './sharePage.js';

export function buildGameHeadScript({ gameId, userId, creatorId, mode = 'app', channel = 'other' }) {
    if (mode === 'web') return webHeadScript({ gameId, userId, creatorId, channel });
    return `<script>
window.__VB_GAME_ID=${jsLiteral(gameId)};window.__VB_USER_ID=${jsLiteral(userId)};window.__VB_CREATOR_ID=${jsLiteral(publicUserId(creatorId))};window.__VB_ENDED=false;
window.AndroidBridge={postScore:function(){},gameOver:function(s){if(!window.__VB_ENDED){window.__VB_ENDED=true;window.__VB_SUBMIT(s)}},reportError:function(){}};
window.webkit=window.webkit||{};window.webkit.messageHandlers=window.webkit.messageHandlers||{};
window.webkit.messageHandlers.gameScore={postMessage:function(d){if(d.gameOver&&!window.__VB_ENDED){window.__VB_ENDED=true;window.__VB_SUBMIT(d.score)}}};
window.__VB_SUBMIT=function(score){
fetch('/api/game-score/'+window.__VB_GAME_ID,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:window.__VB_USER_ID,score:score})}).catch(function(){});
setTimeout(function(){
  var q=encodeURIComponent;
  var dl='riddleverse://game-complete?gameId='+q(window.__VB_GAME_ID)+'&score='+q(score)+'&userId='+q(window.__VB_USER_ID)+'&creatorId='+q(window.__VB_CREATOR_ID);
  var o=document.createElement('div');
  o.id='__vb_game_over';
  o.style.cssText='position:fixed;inset:0;z-index:999999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.75);font-family:system-ui';
  o.innerHTML='<div style="background:#1a1a2e;border-radius:24px;padding:32px 28px;text-align:center;max-width:340px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.5)">'
    +'<div style="font-size:48px;margin-bottom:8px">🏆</div>'
    +'<div style="color:#fff;font-size:22px;font-weight:700;margin-bottom:4px">Game Complete!</div>'
    +'<div style="color:rgba(255,255,255,0.5);font-size:13px;margin-bottom:12px">Score</div>'
    +'<div style="color:#fff;font-size:52px;font-weight:800;margin-bottom:24px">'+score+'</div>'
    +'<a href="'+dl+'&action=playAgain" style="display:block;background:#6C63FF;color:#fff;padding:14px;border-radius:14px;text-decoration:none;font-weight:600;font-size:16px;margin-bottom:10px;box-shadow:0 4px 16px rgba(108,99,255,0.4)">🔄 Play Again <span style="background:rgba(255,255,255,0.2);padding:2px 8px;border-radius:8px;font-size:13px;margin-left:6px">🪙 10</span></a>'
    +'<a href="'+dl+'" style="display:block;color:rgba(255,255,255,0.6);padding:12px;text-decoration:none;font-size:15px">Back to Home</a>'
    +'</div>';
  document.body.appendChild(o);
},1500);
};
</script>`;
}

function webHeadScript({ gameId, userId, creatorId, channel }) {
    const ch = shareChannel({ utm_source: channel });
    const installHref = (isGameId(gameId) ? installRedirectPath(gameId, ch, 'end') : null) || '/play';
    const reportHref = (isGameId(gameId) ? reportRedirectPath(gameId) : null) || '/play';
    return `<script>
window.__VB_GAME_ID=${jsLiteral(gameId)};window.__VB_USER_ID=${jsLiteral(userId)};window.__VB_CREATOR_ID=${jsLiteral(publicUserId(creatorId))};window.__VB_ENDED=false;
window.AndroidBridge={postScore:function(){},gameOver:function(s){if(!window.__VB_ENDED){window.__VB_ENDED=true;window.__VB_SUBMIT(s)}},reportError:function(){}};
window.webkit=window.webkit||{};window.webkit.messageHandlers=window.webkit.messageHandlers||{};
window.webkit.messageHandlers.gameScore={postMessage:function(d){if(d.gameOver&&!window.__VB_ENDED){window.__VB_ENDED=true;window.__VB_SUBMIT(d.score)}}};
window.__VB_SUBMIT=function(score){
fetch('/api/game-score/'+window.__VB_GAME_ID,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userId:window.__VB_USER_ID,score:score})}).catch(function(){});
setTimeout(function(){
  var shown=String(score).replace(/[^0-9.\\-]/g,'');
  var IH=${jsLiteral(installHref)};
  var RH=${jsLiteral(reportHref)};
  var o=document.createElement('div');
  o.id='__vb_game_over';
  o.style.cssText='position:fixed;inset:0;z-index:999999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,0.75);font-family:system-ui';
  var btn='display:block;color:#fff;padding:14px;border-radius:14px;text-decoration:none;font-weight:600;font-size:16px;margin-bottom:10px;';
  o.innerHTML='<div style="background:#1a1a2e;border-radius:24px;padding:28px 24px;text-align:center;max-width:340px;width:90%;box-shadow:0 8px 32px rgba(0,0,0,0.5)">'
    +'<div style="font-size:44px;margin-bottom:6px">\u{1F3C6}</div>'
    +'<div style="color:#fff;font-size:22px;font-weight:700;margin-bottom:4px">Game Complete!</div>'
    +'<div style="color:rgba(255,255,255,0.5);font-size:13px;margin-bottom:8px">Score</div>'
    +'<div style="color:#fff;font-size:48px;font-weight:800;margin-bottom:20px">'+shown+'</div>'
    +'<a href="#" onclick="location.reload();return false" style="'+btn+'background:#6C63FF;box-shadow:0 4px 16px rgba(108,99,255,0.4)">Play again</a>'
    +'<a href="/play" style="'+btn+'background:rgba(255,255,255,0.12)">Play another game</a>'
    +'<a href="'+IH+'" style="'+btn+'background:rgba(255,255,255,0.12)">Create your own game in the app</a>'
    +'<a href="'+RH+'" style="display:block;color:rgba(255,255,255,0.75);padding:12px;text-decoration:underline;font-size:14px">Report this game</a>'
    +'</div>';
  document.body.appendChild(o);
},1500);
};
</script>`;
}
