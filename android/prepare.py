"""Run in the build directory after installing jsqr@1.4.0."""
from pathlib import Path
from shutil import copyfile
import sys
root=Path(__file__).resolve().parents[1]
assets=Path('assets')
assets.mkdir(exist_ok=True)
for src,dest in [('dist/jsQR.js','qr.js'),('LICENSE','jsqr-LICENSE.txt')]:
    copyfile('node_modules/jsqr/'+src,assets/dest)
html=(root/'auth.html').read_text()
reader="""<script src="qr.js"></script>
<script>
if(!window.BarcodeDetector){
 window.BarcodeDetector=class {
  constructor(){this.canvas=document.createElement('canvas')}
  detect(video){
   if(!video.videoWidth)return []
   const scale=Math.min(1,720/video.videoWidth)
   const w=this.canvas.width=Math.round(video.videoWidth*scale)
   const h=this.canvas.height=Math.round(video.videoHeight*scale)
   const c=this.canvas.getContext('2d',{willReadFrequently:true})
   c.drawImage(video,0,0,w,h)
   const hit=jsQR(c.getImageData(0,0,w,h).data,w,h)
   return hit?[{rawValue:hit.data}]:[]
  }
 }
}
</script>"""
(assets/'index.html').write_text(html.replace('<script>',reader+'<script>',1))
import re,base64
for size,out in [(192,assets/'192.png'),(512,Path('res/drawable/pinpost.png'))]:
    out.parent.mkdir(parents=True,exist_ok=True)
    out.write_bytes(base64.b64decode(re.search(str(size)+':"([^"]+)"',(root/'worker.ts').read_text())[1]))
