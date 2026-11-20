-- ============================================================
-- MPL IT Manager — Datos iniciales
-- Ejecutar DESPUÉS de schema.sql
-- ============================================================

-- Empleados
insert into employees (first_name, last_name, email, sede, dept, status, id_usuario, notes) values
('Adriana','Alcerro','adriana.alcerro@mpl.hn','SPS','','active','SPS-0001',''),
('Benjamin','Bustillo','benjamin.bustillo@mpl.hn','TGU','','active','TGU-0001',''),
('Carolina','Canales','carolina.canales@mpl.hn','TGU','','active','TGU-0002',''),
('Dorian','Duron','dorian.duron@mpl.hn','TGU','','active','TGU-0003',''),
('Elena','Espinal','elena.espinal@mpl.hn','TGU','','active','TGU-0004',''),
('Fabio','Fajardo','fabio.fajardo@mpl.hn','SPS','','active','SPS-0002',''),
('Gabriela','Galeano','gabriela.galeano@mpl.hn','TGU','Producción','active','TGU-0005',''),
('Hector','Handal','hector.handal@mpl.hn','TGU','','active','TGU-0006',''),
('Irene','Izaguirre','irene.izaguirre@mpl.hn','TGU','SAC','active','TGU-0007',''),
('Javier','Jimenez','javier.jimenez@mpl.hn','SPS','','active','SPS-0003',''),
('Karla','Kafati','karla.kafati@mpl.hn','SPS','Daños','active','SPS-0004',''),
('Leonardo','Lagos','leonardo.lagos@mpl.hn','SPS','','active','SPS-0005',''),
('Marcela','Mejia','marcela.mejia@mpl.hn','OS','','active','OS-0001',''),
('Nicolas','Nunez','nicolas.nunez@mpl.hn','TGU','','active','TGU-0008',''),
('Olivia','Ochoa','olivia.ochoa@mpl.hn','TGU','','active','TGU-0009',''),
('Pablo','Padilla','pablo.padilla@mpl.hn','TGU','Cobros','active','TGU-0010',''),
('Queralt','Quiroz','queralt.quiroz@mpl.hn','SPS','','active','SPS-0006',''),
('Ricardo','Rivas','ricardo.rivas@mpl.hn','TGU','Reclamos','active','TGU-0011',''),
('Sofia','Suazo','sofia.suazo@mpl.hn','OS','','active','OS-0002',''),
('Tomas','Tabora','tomas.tabora@mpl.hn','OS','IT','active','OS-0003','Soporte Técnico'),
('Ursula','Ugarte','ursula.ugarte@mpl.hn','SPS','','active','SPS-0007',''),
('Victor','Valladares','victor.valladares@mpl.hn','CHL','','active','CHL-0001',''),
('Wendy','Welchez','wendy.welchez@mpl.hn','OS','','active','OS-0004',''),
('Ximena','Ximenez','ximena.ximenez@mpl.hn','TGU','','active','TGU-0012',''),
('Yolanda','Yanes','yolanda.yanes@mpl.hn','SPS','','active','SPS-0008',''),
('Zacarias','Zelaya','zacarias.zelaya@mpl.hn','TGU','Gerencia','active','TGU-0013',''),
('Amanda','Argueta','amanda.argueta@mpl.hn','TGU','Gerencia','active','TGU-0014',''),
('Bruno','Barahona','bruno.barahona@mpl.hn','SPS','','active','SPS-0009',''),
('Clara','Castellanos','clara.castellanos@mpl.hn','SPS','RRHH','active','SPS-0011',''),
('Diego','Discua','diego.discua@mpl.hn','SPS','','active','SPS-0012',''),
('Emilia','Erazo','emilia.erazo@mpl.hn','TGU','','active','TGU-0016',''),
('Federico','Ferrera','federico.ferrera@mpl.hn','TGU','','active','TGU-0018',''),
('Gretel','Guzman','gretel.guzman@mpl.hn','TGU','','active','TGU-0019',''),
('Hugo','Hiraldo','hugo.hiraldo@mpl.hn','TGU','Producción TGA','active','TGU-0020',''),
('Isabel','Interiano','isabel.interiano@mpl.hn','OS','','active','OS-0006',''),
('Joaquin','Juarez','joaquin.juarez@mpl.hn','TGU','','active','TGU-0022',''),
('Lucia','Lanza','lucia.lanza@mpl.hn','TGU','','active','TGU-0023',''),
('Mateo','Matute','mateo.matute@mpl.hn','SPS','','active','SPS-0013',''),
('Natalia','Nolasco','natalia.nolasco@mpl.hn','OS','','active','OS-0007',''),
('Oscar','Osorio','oscar.osorio@mpl.hn','SPS','','active','SPS-0014',''),
('Patricia','Portillo','patricia.portillo@mpl.hn','CHL','','active','CHL-0002',''),
('Rafael','Reyes','rafael.reyes@mpl.hn','TGU','Reclamos','active','SPS-0015',''),
('Selene','Sevilla','selene.sevilla@mpl.hn','SPS','Reclamos','inactive','SPS-0016','Suspendida'),
('Teodoro','Trejo','teodoro.trejo@mpl.hn','TGU','Contabilidad','active','TGU-0017','');

-- Equipos
insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, anydesk, it_tag, notes)
select 'laptop','Lenovo','V15 G4 1RU','SN4148037614',580,'assigned',id,'9523726835','MPL2434063',''
from employees where email='karla.kafati@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, anydesk, notes)
select 'laptop','Lenovo','V15 G4 1RU','SN2142319768',580,'assigned',id,'9345042143',''
from employees where email='oscar.osorio@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, notes)
select 'laptop','Lenovo','V15 G4 1RU','SN3560991834',580,'assigned',id,''
from employees where email='rafael.reyes@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, notes)
select 'laptop','Lenovo','V15 G4 1RU','SN3876597482',580,'assigned',id,''
from employees where email='selene.sevilla@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, it_tag, notes) values
('laptop','Lenovo','V15 G4 1RU','SN3153072222',580,'available','TI-51','Spare Soporte IT'),
('laptop','Lenovo','V15 G4 ABP','SN0129657514',580,'available','TI-53','Sin asignar');

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, anydesk, notes)
select 'laptop','Dell','Latitude 7410','GRV8Z33',950,'assigned',id,'9563328106',''
from employees where email='leonardo.lagos@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, anydesk, notes)
select 'laptop','Dell','Latitude 7410','2JQPR73',950,'assigned',id,'9625247793',''
from employees where email='yolanda.yanes@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, notes)
select 'laptop','Dell','Latitude 7410','3GXXP73',950,'assigned',id,''
from employees where email='mateo.matute@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, notes)
select 'laptop','Dell','Inspiron 15 3510','HSGC4L3',600,'assigned',id,''
from employees where email='gabriela.galeano@mpl.hn';

insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','C1G3573','assigned',id,'' from employees where email='ximena.ximenez@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','SN3755688698','assigned',id,'' from employees where email='joaquin.juarez@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','SN1756760316','assigned',id,'' from employees where email='hugo.hiraldo@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','8J4Y373','assigned',id,'' from employees where email='carolina.canales@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','GMGBS73','assigned',id,'' from employees where email='pablo.padilla@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','HT9Z8L2','assigned',id,'' from employees where email='olivia.ochoa@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','CQQD5L2','assigned',id,'' from employees where email='irene.izaguirre@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','BZYZZ53','assigned',id,'' from employees where email='emilia.erazo@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','8FDQ5G3','assigned',id,'' from employees where email='ricardo.rivas@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','1YZK8L2','assigned',id,'' from employees where email='nicolas.nunez@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','9JDQDL','assigned',id,'' from employees where email='lucia.lanza@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','5N3QQ73','assigned',id,'' from employees where email='gretel.guzman@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','2K392J3','assigned',id,'' from employees where email='elena.espinal@mpl.hn';
insert into assets (type, brand, model, serie, status, notes) values
('laptop','HP','','BQQFBZ1','available','Recepción - sin asignar');

-- Licencias
insert into licenses (name, provider, plan, company, cost_per_unit, billing_cycle, total_units, renewal_date, payment_method) values
('Google Workspace','Nubosoft','Enterprise Standard','MPL Asesores',194.4,'annual',56,'2027-04','Plataforma Nubosoft'),
('Salesforce','Salesforce','Lightning Platform Starter','MPL Asesores',11.92,'annual',15,'2026-09','Débito'),
('Salesforce','Salesforce','Sales & Service Cloud','MPL Asesores',90.18,'annual',14,'2026-09','Débito'),
('Salesforce Community','Salesforce','Customer Community','MPL Asesores',3.15,'annual',9,'2026-09','Débito'),
('Tableau Creator','Salesforce','Creator','MPL Asesores',75,'annual',1,'2027-02',''),
('Tableau Explorer','Salesforce','Explorer','MPL Asesores',42,'annual',1,'2027-02',''),
('Tableau Viewer','Salesforce','Viewer','MPL Asesores',15,'annual',1,'2027-02',''),
('XFILES PRO','CEPTES Software','Standard','MPL Asesores',59.88,'annual',35,'2026-08','PayPal'),
('QuickBooks','Intuit','Online Plus','MPL Asesores',388.8,'annual',1,'2024-05','Amex MPLA 7001'),
('Microsoft Office 365','Microsoft','Office 365 Personal','MPL Asesores',79.99,'annual',3,'2025-01','VISA-6650'),
('ChatGPT Plus','OpenAI','ChatGPT Plus','MPL Asesores',20,'monthly',1,'2026-03','VISA-1530'),
('Canva Pro','Canva','Pro','MPL Asesores',55,'annual',1,'2026-04','VISA-1530'),
('Claude Pro','Anthropic','Pro','MPL Asesores',20,'monthly',3,'2026-07','Mastercard-8797'),
('Google Workspace','Google','Workspace Starter','Aisa Asistencias',6,'monthly',3,'2024-01','VISA-0509'),
('QuickBooks','Intuit','Online Plus','Aisa Asistencias',410.4,'annual',1,'2025-01','VISA-0509');

-- Asignar Google Workspace a todos los empleados activos
insert into license_assignments (license_id, employee_id)
select l.id, e.id
from licenses l, employees e
where l.name = 'Google Workspace' and l.provider = 'Nubosoft' and e.status = 'active';
