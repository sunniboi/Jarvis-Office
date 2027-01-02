# Aufruf: sprich.py REFERENZ.wav TEXT.txt AUSGABE.wav [temp]
import sys,socket,time,numpy as np,soundfile as sf
for z in ('1.1.1.1','huggingface.co'):
    try: socket.create_connection((z,443),2); sys.exit('ABBRUCH: Netz ist erreichbar')
    except OSError: pass
from pokka import PokkaTTS
ref,txt,out=sys.argv[1:4]; temp=float(sys.argv[4]) if len(sys.argv)>4 else .25
t=time.time(); tts=PokkaTTS.from_pretrained('/opt/klon/weights/pokka-q8',backend='cpu')
v=tts.encode_voice(ref); w,i=tts.generate(open(txt).read().strip(),lang='de',voice=v,temp=temp)
sf.write(out,w,tts.SAMPLE_RATE); print(out,tts.backend,round(len(w)/tts.SAMPLE_RATE,1),'s Ton in',round(time.time()-t,1),'s')
