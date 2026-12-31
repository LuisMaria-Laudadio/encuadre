import csv,collections,random,json
import os
G=os.environ.get('DATOS','datos')+'/'; V=O=G+'oi/'
random.seed(7)
nom=dict(r[:2] for r in csv.reader(open(V+'oidv7-class-descriptions.csv')))
PAISAJE=set('Landscape;Natural landscape;Beach;Coast;Mountain;Mountain range;Sunset;Sunrise;Dusk;Dawn;Horizon;Lake;Waterfall;Desert;Dune;Fog;Mist;Meadow;Forest;Autumn;Lighthouse;Cityscape;Skyline;Pier;Cliff;Glacier;Hill;Valley;Canyon;River;Wave;Shore;Evening;Afterglow;Reflection;Crater lake;Glacial lake;Mountain pass;Mountain river;Mountain village;Coastal and oceanic landforms;Loch;Fjord;Sea;Ocean;Snow;Winter;Highland;Plain;Prairie;Field;Woodland;Sky;Cloud;Island;Volcano;Bay;Tower;Castle;Bridge;Sailboat;Windmill;Palm tree'.split(';'))
AEST=set('Macro photography;Still life photography;Still life;Flower;Rose;Tulip;Sunflower;Latte;Latte art;Coffee cup;Espresso;Cappuccino;Architecture;Monochrome photography;Night;Street light;Lantern;Candle;Stairs;Window;Alley;Street;Petal;Cherry blossom;Blossom;Dessert;Vase;Bird;Butterfly;Boat;Bicycle;Vintage car;Swan;Deer;Horse;Cat;Garden;Leaf;Close-up;Houseplant;Cocktail;Wine glass;Lavender;Dandelion;Silhouette'.split(';'))
NO=set('Text;Font;Poster;Logo;Screenshot;Map;Diagram;Cartoon;Drawing;Illustration;Painting;Sketch;Document;Handwriting;Brand;Number;Advertising;Signage;Graphics;Animation;Comics;Selfie;Human face;Crowd;Audience;Team;Sports;Player;Collage;Photograph album;Money;Stamp;Mural;Art;Visual arts;Modern art;Toy;Team sport;Mannequin;Billboard;Banner;Whiteboard;Electronics;Computer;Laptop;Television;Mobile phone;Book;Anime;Video game software;Portrait'.split(';'))
def leer(f):
    e=collections.defaultdict(set)
    for r in csv.DictReader(open(f)):
        if float(r['Confidence'])>0: e[r['ImageID']].add(nom.get(r['LabelName'],'?'))
    return e
sal={}
for parte,lab,met in (('test',O+'test-labels.csv',O+'test-meta.csv'),('validation',V+'oidv7-val-annotations-human-imagelabels.csv',V+'validation-images-with-rotation.csv')):
    e=leer(lab); l=[]
    for r in csv.DictReader(open(met)):
        s=e.get(r['ImageID'],())
        if r['Rotation'] not in('','0','0.0') or set(s)&NO: continue
        p,a=len(set(s)&PAISAJE),len(set(s)&AEST)
        if p or a: l.append((r['ImageID'],'p' if p else 'a',p+a,r['Author']))
    # Como mucho 12 por autor, para no aprender el gusto de uno solo.
    random.shuffle(l); n=collections.Counter(); q=[]
    for t in sorted(l,key=lambda t:-min(t[2],3)):
        if n[t[3]]<12: n[t[3]]+=1; q.append(t)
    print(parte,len(l),len(q),collections.Counter(t[1] for t in q),'autores',len(n)); sal[parte]=[t[:3] for t in q]
json.dump(sal,open(G+'lista.json','w'))
