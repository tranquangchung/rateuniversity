"""Tạo data/universities.json từ tools/schools.txt. Toạ độ: Wikidata -> Nominatim -> trung tâm thành phố (approx).
Chỉ nhận toạ độ nằm đúng tỉnh. Dùng: python3 tools/build_schools.py CACHE.json"""
import json, re, sys, time, unicodedata, urllib.parse, urllib.request, zlib, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
cache_p = pathlib.Path(sys.argv[1]); cache = json.loads(cache_p.read_text()) if cache_p.exists() else {}
NAM = {'TP. Hồ Chí Minh','Đồng Nai','Tây Ninh','Cần Thơ','Vĩnh Long','Đồng Tháp','An Giang','Cà Mau'}
TRUNG = {'Thanh Hóa','Nghệ An','Hà Tĩnh','Quảng Trị','Huế','Đà Nẵng','Quảng Ngãi','Gia Lai','Đắk Lắk','Khánh Hòa','Lâm Đồng'}
CITY = {'Hà Nội':(21.0285,105.8542),'TP. Hồ Chí Minh':(10.7769,106.7009),'Đà Nẵng':(16.0544,108.2022),'Huế':(16.4637,107.5909),'Thái Nguyên':(21.5942,105.8482),'Hải Phòng':(20.8449,106.6881),'Cần Thơ':(10.0452,105.7469),'Quảng Ninh':(20.9599,107.0425),'Đồng Nai':(10.9574,106.8427),'Sơn La':(21.3270,103.9141),'Tuyên Quang':(21.8236,105.2142),'Nghệ An':(18.6796,105.6813),'Quảng Trị':(17.4689,106.6223),'Khánh Hòa':(12.2388,109.1967),'Lâm Đồng':(11.9404,108.4583),'Tây Ninh':(10.5359,106.4137),'Vĩnh Long':(10.2537,105.9722),'Đồng Tháp':(10.4938,105.6882),'An Giang':(10.3864,105.4352),'Cà Mau':(9.2940,105.7278)}
OLD = {'qnamuni':(15.5736,108.4740),'pyu':(13.0955,109.3209),'muce':(13.0955,109.3209),'hmtu':(20.9373,106.3146),'saodo':(21.107,106.395),'ndun':(20.4200,106.1683),'nute':(20.4200,106.1683),'hluv':(20.2506,105.9745),'tbump':(20.4463,106.3366),'tbu':(20.4463,106.3366),'utehy':(20.6464,106.0511),'phanthiet':(10.9804,108.2615),'hpu2':(21.3089,105.6049),'tdmu':(10.9805,106.6745),'eiu':(11.0540,106.6650),'bdu':(10.9805,106.6745),'bvu':(10.3460,107.0843),'pvu':(10.4963,107.1684),'bafu':(21.2731,106.1946),'pdu':(15.1214,108.8044),'qnu':(13.7820,109.2197),'quangtrung':(13.7820,109.2197),'ttn':(12.6667,108.0378),'bmtu':(12.6667,108.0378),'ukh':(12.2388,109.1967),'tbd':(12.2388,109.1967),'hvhq':(12.2388,109.1967),'yersin':(11.9404,108.4583),'hvlq':(11.9404,108.4583),'dla':(10.5359,106.4137),'tgu':(10.3600,106.3600),'kgu':(9.9150,105.1450),'cuulong':(10.2537,105.9722),'mtu':(10.2537,105.9722),'utb':(21.3270,103.9141),'uhl':(20.9599,107.0425),'hvu':(21.3227,105.4019),'vui':(21.3227,105.4019),'hdu':(19.8067,105.7852),'dvtdt':(19.8067,105.7852),'vute':(18.6796,105.6813),'htu':(18.3428,105.9057),'dntu':(10.9574,106.8427)}
# Toạ độ chọn tay từ kết quả OpenStreetMap (tên khác một chút nên không tự khớp):
# gồm cả trường toạ độ cũ sai do nguồn tự khớp nhầm, hoặc toạ độ cũ là cơ sở 2 —
# thay hết bằng node OSM đúng tên của trụ sở chính.
FIX = {'ussh-hn':(20.99550,105.80714),'ued-hn':(20.99137,105.79747),'pccc':(21.00030,105.79434),'usth':(21.04815,105.80118),'cmcu':(20.98027,105.76645),'tnus':(21.58870,105.80979),'utehy':(20.84312,106.00772),'hueuni-kh':(16.45979,107.59262),'hufl':(16.44314,107.59974),'dut':(16.07502,108.15272),'muce':(13.09443,109.31831),'pnt':(10.77289,106.66619),'sgu':(10.75908,106.68279),'hungvuong-hcm':(10.75327,106.66034),'bvu':(10.34863,107.08218),'ul-hn':(21.0379,105.78245),'dhhp':(20.80752,106.62045),'phuxuan':(16.45073,107.5854),'iuh':(10.82202,106.68757),'nttu':(10.76114,106.70952),'siu':(10.8055,106.7323),'vhu':(10.78418,106.64128),'tantao':(10.79218,106.44127),'qui':(21.05946,106.62345),'hlu':(21.02124,105.81003),'hubt':(20.99963,105.87798),'ufm':(10.81108,106.68037)}
key = lambda s: re.sub(r'[^a-z0-9]+', ' ', re.sub(r'[\u0300-\u036f]', '', unicodedata.normalize('NFD', s.lower().replace('đ','d'))).replace('dhqg','dai hoc quoc gia').replace('tp ho','thanh pho ho').replace('tp. ho','thanh pho ho').replace('tp.hcm','thanh pho ho chi minh').replace(', dh ',', dai hoc ')).strip().removeprefix('truong ').strip()
geo = {f['properties']['name']: f['geometry'] for f in json.load(open(R/'public/data/vn-provinces.json'))['features']}
def ring(x, y, r):
    c = False
    for (x1,y1),(x2,y2) in zip(r, r[1:]+r[:1]):
        if (y1>y)!=(y2>y) and x < (x2-x1)*(y-y1)/(y2-y1)+x1: c = not c
    return c
def inside(prov, lat, lng):
    g = geo[prov]; ps = g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
    if any(ring(lng, lat, p[0]) and not any(ring(lng, lat, h) for h in p[1:]) for p in ps): return True
    # ranh giới đã đơn giản hoá nên cho lệch ~6 km quanh mép
    return any(dist(lng, lat, a, b) < .055 for p in ps for a, b in zip(p[0], p[0][1:]))
def dist(x, y, a, b):
    dx, dy = b[0]-a[0], b[1]-a[1]; L = dx*dx+dy*dy
    t = max(0, min(1, ((x-a[0])*dx+(y-a[1])*dy)/L)) if L else 0
    return ((x-a[0]-t*dx)**2+(y-a[1]-t*dy)**2)**.5
FILL = set('truong dai hoc quoc gia vien va thanh pho ho chi minh ha noi hue da nang thai nguyen dhqghn dhqg hcm tphcm tp viet nam usth vju co so chinh'.split())
def same(name, shown, prov):
    """Tên tra được phải đủ từ riêng của tên trường và không thừa từ lạ (tránh Kinh tế -> Kinh tế Quốc dân)."""
    a, b = set(key(name.split(',')[0]).split()), set(key(shown.split(',')[0]).split())
    return (a - FILL) <= b and not (b - a - FILL - set(key(prov).split())) and not re.search(r'cơ sở [2-9]|khoa ', shown.split(',')[0], re.I)
wd = {}
for b in json.load(open(R/'data/wikidata_raw.json'))['results']['bindings']:
    if 'vi' in b:
        e = wd.setdefault(key(re.sub(r'\(.*?\)', '', b['vi']['value'])), {})
        if 'c' in b: e['ll'] = tuple(map(float, b['c']['value'][6:-1].split()))[::-1]
        if 'inc' in b: e['y'] = int(b['inc']['value'][:4])
def nomi(q):
    if q not in cache:
        u = 'https://nominatim.openstreetmap.org/search?' + urllib.parse.urlencode({'q':q,'countrycodes':'vn','format':'json','limit':5})
        try: cache[q] = [(float(r['lat']),float(r['lon']),r.get('class'),r.get('type'),r['display_name']) for r in json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent':'school-map-build/1.0'}), timeout=15))]
        except Exception as e: print('lỗi mạng', q, e); return []
        cache_p.write_text(json.dumps(cache, ensure_ascii=False)); time.sleep(1.2)
    return cache[q]
COLORS = ['#8c1d2f','#1f4e8c','#1b6b4a','#6b3fa0','#8a4b08','#0f5e6e','#5b3a29','#3b4a8f','#7a2467','#46601a']
out, src = [], {'wikidata':0,'nominatim':0,'approx':0}
for line in (R/'tools/schools.txt').read_text().splitlines():
    if not line or line[0]=='#': continue
    p = line.split('|'); i, sh, name, prov, t, field = p[:6]; old = p[6] if len(p) > 6 else ''  # cột 7 (tùy chọn): tên cũ, tìm kiếm vẫn khớp tên cũ
    lname = old or name  # geocode theo tên cũ: tên mới chưa có trên Wikidata/Nominatim
    w = wd.get(key(lname), {}); ll, approx = None, False
    if i in FIX and inside(prov, *FIX[i]): ll = FIX[i]; src['nominatim'] += 1
    elif 'll' in w and inside(prov, *w['ll']): ll = w['ll']; src['wikidata'] += 1
    if not ll:
        full = lname.replace('ĐHQG TP.HCM','Đại học Quốc gia Thành phố Hồ Chí Minh').replace('ĐHQG','Đại học Quốc gia').replace(', ĐH ',', Đại học ').replace('TP. Hồ','Thành phố Hồ')
        for q in dict.fromkeys([full, full.replace('Trường ','',1), lname.split(',')[0] + ', ' + prov.replace('TP. ','')]):
            hit = next((r for r in nomi(q) if r[2] in('amenity','building','office') and r[3] in('university','college','yes','school','educational_institution') and same(lname, r[4], prov) and inside(prov, r[0], r[1])), None)
            if hit: ll = hit[:2]; src['nominatim'] += 1; break
    if not ll: ll = OLD.get(i) or CITY[prov]; approx = True; src['approx'] += 1; print('gần đúng:', i, name)
    if not inside(prov, *ll): print('LỆCH TỈNH', i, prov, ll)
    out.append(dict(id=i, name=name, short=sh, province=prov, region='nam' if prov in NAM else 'trung' if prov in TRUNG else 'bac', type='cong' if t=='c' else 'tu', field=field, founded=w.get('y'), lat=round(ll[0],5), lng=round(ll[1],5), approx=approx, color=COLORS[zlib.crc32(i.encode())%len(COLORS)], **({'old': old} if old else {})))
assert len({s['id'] for s in out})==len({s['name'] for s in out})==len({s['short'] for s in out})==len(out), [x for x in out if sum(y['short']==x['short'] for y in out)>1]
assert {s['field'] for s in out} <= set('ky-thuat kinh-te y-duoc su-pham nghe-thuat luat-xa-hoi nong-lam quan-su-cong-an da-nganh'.split())
(R/'data/universities.json').write_text('[\n'+',\n'.join(json.dumps(s, ensure_ascii=False) for s in out)+'\n]\n')
print(len(out), src)
