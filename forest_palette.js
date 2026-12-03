/* Giant Forest palette atlas. Load only on entering the forest, cache cropped sprites.
 * Original user-supplied source sheets remain in Emberdeep-Forest-Palette.zip.
 */
(function(root){
  'use strict';
  var CC=root.CC=root.CC||{}, P=CC.ForestPalette={ready:false,trees:[],grass:[],dirt:[],props:[]}, pending=null;
  function crop(im,b,limit,fade,clean){
    var c=root.document.createElement('canvas'), w=b[2]-b[0],h=b[3]-b[1],scale=Math.min(1,limit/Math.max(w,h));
    c.width=Math.max(1,Math.round(w*scale));c.height=Math.max(1,Math.round(h*scale));
    var x=c.getContext('2d');x.imageSmoothingEnabled=true;x.drawImage(im,b[0],b[1],w,h,0,0,c.width,c.height);
    if(clean){
      var pixels=x.getImageData(0,0,c.width,c.height),d=pixels.data;
      for(var i=3;i<d.length;i+=4){var a=d[i];d[i]=a<15?0:a>246?255:Math.round((a-15)*255/231);}
      x.putImageData(pixels,0,0);
    }
    if(fade){
      var g=x.createLinearGradient(0,0,0,c.height*0.38);
      g.addColorStop(0,'rgba(0,0,0,1)');g.addColorStop(.25,'rgba(0,0,0,.89)');g.addColorStop(.65,'rgba(0,0,0,.32)');g.addColorStop(1,'rgba(0,0,0,0)');
      x.globalCompositeOperation='destination-out';x.fillStyle=g;x.fillRect(0,0,c.width,c.height*.38);x.globalCompositeOperation='source-over';
    }
    return c;
  }
  function rectangles(xs,y0,y1){return xs.slice(0,-1).map(function(x,i){return [x,y0,xs[i+1],y1];});}
  var configs={
    green:{
      trees:rectangles([0,344,630,927,1237,1536],0,374).concat(rectangles([0,322,601,929,1249,1536],378,758)),
      grass:[[14,781,82,852],[92,781,157,852],[172,781,237,852],[333,781,402,852],[14,945,82,1013]],
      dirt:[[114,870,137,931],[267,787,291,849],[194,887,223,927]],
      bushes:[[423,774,533,859],[539,774,639,859],[642,773,744,860],[746,774,849,860],[851,775,929,860],[426,862,524,937],[527,869,604,937],[606,869,681,937],[684,866,778,937],[779,869,847,938],[455,941,539,1017]],
      rocks:[[936,773,1065,863],[850,865,982,954],[984,874,1050,918],[970,919,1031,955],[857,960,909,994],[916,951,962,986],[967,963,1009,987]],
      logs:[[1071,775,1227,853],[1061,866,1211,931],[1235,769,1298,852],[1232,865,1340,956],[1338,873,1410,1009]],
      sticks:[[1016,944,1110,997],[1112,944,1207,997]],
      mushrooms:[[548,942,636,1014],[642,951,727,1014],[729,942,809,1013],[810,950,846,1014]]
    },
    moonlit:{
      trees:rectangles([0,249,480,710,930,1159],0,483).concat(rectangles([0,243,459,689,902,1154],489,1014)),
      grass:[[1168,18,1234,92],[1244,18,1309,92],[1319,18,1383,92],[1394,18,1457,92],[1467,18,1528,92],[1168,100,1234,173]],
      dirt:[[1340,266,1366,333],[1490,268,1510,330],[1340,352,1370,404]],
      bushes:[[1160,434,1228,489],[1230,434,1291,489],[1294,434,1353,489],[1355,434,1416,489],[1417,434,1473,489],[1475,434,1535,489],[1160,493,1228,546],[1230,493,1291,546],[1294,493,1353,546],[1355,493,1416,546],[1417,493,1473,546],[1475,493,1535,546]],
      rocks:[[1160,546,1282,610],[1283,551,1341,606],[1342,548,1415,606],[1416,549,1464,606],[1466,548,1535,607],[1338,768,1375,801],[1400,759,1462,806],[1465,759,1534,806]],
      logs:[[1158,610,1303,678],[1306,610,1423,678],[1425,610,1535,678],[1138,685,1224,757],[1225,680,1326,757],[1327,680,1429,757],[1430,680,1535,757]],
      sticks:[[1136,764,1227,805],[1229,764,1328,805]],
      mushrooms:[[1131,809,1214,873],[1219,809,1305,873],[1316,800,1401,873],[1403,809,1470,873],[1472,809,1535,873]]
    }
  };
  function unpack(buffer){
    var v=new DataView(buffer),out={},p=0;
    while(p+30<=v.byteLength&&v.getUint32(p,true)===0x04034b50){
      var flags=v.getUint16(p+6,true),method=v.getUint16(p+8,true),size=v.getUint32(p+18,true),length=v.getUint32(p+22,true),nl=v.getUint16(p+26,true),el=v.getUint16(p+28,true),start=p+30+nl+el;
      if((flags&9)||start+size>v.byteLength)throw Error('Unsupported palette ZIP entry');
      var name=new TextDecoder().decode(new Uint8Array(buffer,p+30,nl)),m=/forest_palette_sheet_(green|moonlit)\.png$/.exec(name);
      if(m){if(length>5000000||!size||!(method===0||method===8))throw Error('Invalid palette sheet');
        var blob=new Blob([new Uint8Array(buffer,start,size)]);
        out[m[1]]=method===0?Promise.resolve(blob):new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      }
      p=start+size;
    }
    if(!out.green||!out.moonlit)throw Error('Missing palette sheets');
    return out;
  }
  function decode(blob){
    return new Promise(function(resolve,reject){
      var img=new root.Image(),url=root.URL.createObjectURL(blob);
      img.onload=function(){root.URL.revokeObjectURL(url);if(img.naturalWidth===1536&&img.naturalHeight===1024)resolve(img);else reject(Error('Unexpected atlas dimensions'));};
      img.onerror=function(){root.URL.revokeObjectURL(url);reject(Error('Palette decode failed'));};img.src=url;
    });
  }
  function add(im,cfg){
    cfg.trees.forEach(function(b){P.trees.push(crop(im,b,384,true,true));});
    cfg.grass.forEach(function(b){P.grass.push(crop(im,b,64,false,false));});
    cfg.dirt.forEach(function(b){P.dirt.push(crop(im,b,64,false,false));});
    ['bushes','rocks','logs','sticks','mushrooms'].forEach(function(kind){cfg[kind].forEach(function(b){P.props.push({kind:kind,im:crop(im,b,100,false,true)});});});
  }
  P.load=function(){
    if(pending||!root.document||!root.fetch||!root.Image)return pending;
    pending=root.fetch('Emberdeep-Forest-Palette.zip').then(function(r){if(!r.ok)throw Error('Palette ZIP unavailable');return r.arrayBuffer();}).then(function(b){
      var z=unpack(b);return Promise.all([z.green.then(decode),z.moonlit.then(decode)]);
    }).then(function(images){add(images[0],configs.green);add(images[1],configs.moonlit);P.ready=P.trees.length===20;return P.ready;}).catch(function(e){P.ready=false;if(root.console)root.console.warn('Forest palette fallback:',e);return false;});
    return pending;
  };
  P.drawTree=function(ctx,sx,sy,hv,T){
    if(!P.ready)return false;
    var ix=Math.min(P.trees.length-1,Math.max(0,Math.floor(hv*P.trees.length))),im=P.trees[ix];
    var height=Math.round(T*(7.3+2.15*((hv*20)%1))),width=Math.min(Math.round(height*im.width/im.height),Math.round(T*5.4));
    ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(im,Math.round(sx+T/2-width/2),Math.round(sy+T-2-height),width,height);ctx.restore();return true;
  };
  P.drawFloor=function(ctx,kind,sx,sy,hv,T){
    if(!P.ready||!(kind===0||kind===2))return false;
    var list=kind===2?P.dirt:P.grass,im=list[Math.min(list.length-1,Math.floor(hv*list.length))];
    ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(im,sx,sy,T+.5,T+.5);ctx.restore();return true;
  };
  P.drawDebris=function(ctx,sx,sy,hv,T){
    if(!P.ready||hv<.86)return;
    var ix=Math.floor((hv-.86)/.14*P.props.length)%P.props.length,p=P.props[ix],im=p.im;
    var w=T*(p.kind==='logs'?1.10:p.kind==='rocks'?.72:p.kind==='sticks'?.75:p.kind==='mushrooms'?.54:.85),h=w*im.height/im.width;
    h=Math.min(h,T*.85);
    ctx.save();ctx.imageSmoothingEnabled=false;ctx.drawImage(im,Math.round(sx+(T-w)/2),Math.round(sy+T-h-2),Math.round(w),Math.round(h));ctx.restore();
  };
})(window);
