"""Gộp ranh giới 63 tỉnh cũ (geoBoundaries VNM ADM1, public domain) thành 34 tỉnh/thành mới.
Cần shapely. Dùng: python build_map.py adm1.geojson ../public/data/vn-provinces.json"""
import json, sys, unicodedata
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
MERGE = {
 'Tuyên Quang':['Hà Giang'],'Lào Cai':['Yên Bái'],'Thái Nguyên':['Bắc Kạn'],'Phú Thọ':['Vĩnh Phúc','Hòa Bình'],
 'Bắc Ninh':['Bắc Giang'],'Hưng Yên':['Thái Bình'],'Hải Phòng':['Hải Dương'],'Ninh Bình':['Hà Nam','Nam Định'],
 'Quảng Trị':['Quảng Bình'],'Đà Nẵng':['Quảng Nam'],'Quảng Ngãi':['Kon Tum'],'Gia Lai':['Bình Định'],
 'Khánh Hòa':['Ninh Thuận'],'Lâm Đồng':['Đắk Nông','Bình Thuận'],'Đắk Lắk':['Phú Yên'],
 'TP. Hồ Chí Minh':['Ho Chi Minh','Bình Dương','Bà Rịa–Vũng Tàu','Côn Đảo'],'Đồng Nai':['Bình Phước'],
 'Tây Ninh':['Long An'],'Cần Thơ':['Sóc Trăng','Hậu Giang'],'Vĩnh Long':['Bến Tre','Trà Vinh'],
 'Đồng Tháp':['Tiền Giang'],'Cà Mau':['Bạc Liêu'],'An Giang':['Kiên Giang'],'Huế':['Thừa Thiên Huế'],
 'Hà Nội':[],'Lai Châu':[],'Điện Biên':[],'Sơn La':[],'Lạng Sơn':[],'Quảng Ninh':[],'Thanh Hóa':[],'Nghệ An':[],
 'Hà Tĩnh':[],'Cao Bằng':[]}
n = lambda s: unicodedata.normalize('NFC', s).strip()
src = {n(f['properties']['shapeName']): shape(f['geometry']).buffer(0) for f in json.load(open(sys.argv[1]))['features']}
used, out = set(), []
rnd = lambda c: [rnd(x) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], 4), round(c[1], 4)]
for new, olds in MERGE.items():
    names = [x for x in [new, *olds] if n(x) in src]; used |= {n(x) for x in names}
    g = unary_union([src[n(x)].buffer(.004) for x in names]).buffer(-.004).simplify(.003)
    m = mapping(g); out.append({'type':'Feature','properties':{'name':new},'geometry':{'type':m['type'],'coordinates':rnd(m['coordinates'])}})
assert used == set(src), set(src) - used
assert len(out) == 34
json.dump({'type':'FeatureCollection','features':out}, open(sys.argv[2],'w'), ensure_ascii=False, separators=(',',':'))
