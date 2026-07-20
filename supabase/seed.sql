-- ============================================================
-- MPL IT Manager — Datos iniciales
-- Ejecutar DESPUÉS de schema.sql
-- ============================================================

-- Empleados
insert into employees (first_name, last_name, email, sede, dept, status, id_usuario, notes) values
('Alejandra','Cordoba','alejandra.cordoba@mpl.hn','SPS','','active','SPS-0001',''),
('Alfredo','Lara','alfredo.lara@mpl.hn','TGU','','active','TGU-0001',''),
('Alicia','Sierra','alicia.sierra@mpl.hn','TGU','','active','TGU-0002',''),
('Cesar','Alvarado','cesar.alvarado@mpl.hn','TGU','','active','TGU-0003',''),
('Cristiam','Quintana','cristiam.quintana@mpl.hn','TGU','','active','TGU-0004',''),
('Cruz','Medina','cruz.medina@mpl.hn','SPS','','active','SPS-0002',''),
('Daniel','Baquedano','produccion.tga1@mpl.hn','TGU','Producción','active','TGU-0005',''),
('Eduardo','Pedemonte Lara','eduardo.pedemonte@mpl.hn','TGU','','active','TGU-0006',''),
('Elizabeth','Gomez','oficialsac1@mpl.hn','TGU','SAC','active','TGU-0007',''),
('Gerardo','Sarmiento','gerardo.sarmiento@mpl.hn','SPS','','active','SPS-0003',''),
('Giselle','Vasquez','auxiliardanos@mpl.hn','SPS','Daños','active','SPS-0004',''),
('Gloria','Irias','gloria.irias@mpl.hn','SPS','','active','SPS-0005',''),
('Greicy','Almendares','greicy.almendares@mpl.hn','OS','','active','OS-0001',''),
('Harold','Sierra','harold.sierra@mpl.hn','TGU','','active','TGU-0008',''),
('Himelda','Lopez','himelda.lopez@mpl.hn','TGU','','active','TGU-0009',''),
('Ingrid','Turcios','cobros@mpl.hn','TGU','Cobros','active','TGU-0010',''),
('Iris','Caballero','iris.caballero@mpl.hn','SPS','','active','SPS-0006',''),
('Isaac','Ventura','reclamos.tgu@mpl.hn','TGU','Reclamos','active','TGU-0011',''),
('Jacobo','Paz','jacobo.paz@mpl.hn','OS','','active','OS-0002',''),
('Jeffrey','Martinez','soportetecnico@mpl.hn','OS','IT','active','OS-0003','Soporte Técnico'),
('Jose','Espinoza','jose.espinoza@mpl.hn','SPS','','active','SPS-0007',''),
('Jose Rutilio','Flores','joserutilio.flores@mpl.hn','CHL','','active','CHL-0001',''),
('Julio','Vasquez','julio.vasquez@mpl.hn','OS','','active','OS-0004',''),
('Karen','Rodriguez Velasquez','karen.rodriguez@mpl.hn','TGU','','active','TGU-0012',''),
('Kevin','Murillo','kevin.murillo@mpl.hn','SPS','','active','SPS-0008',''),
('Marcelo C','Pedemonte del Castillo','mcpedemonte@mpl.hn','TGU','Gerencia','active','TGU-0013',''),
('Marcelo','Pedemonte Lara','marcelo.pedemonte@mpl.hn','TGU','Gerencia','active','TGU-0014',''),
('Martin','Andrade','martin.andrade@mpl.hn','SPS','','active','SPS-0009',''),
('Michelle','Ruiz','rrhh@mpl.hn','SPS','RRHH','active','SPS-0011',''),
('Nancy','Aguilera','nancy.aguilera@mpl.hn','SPS','','active','SPS-0012',''),
('Nelson','Hernandez','nelson.hernandez@mpl.hn','TGU','','active','TGU-0016',''),
('Ogla','Ramos','ogla.ramos@mpl.hn','TGU','','active','TGU-0018',''),
('Olga','Vargas','olga.vargas@mpl.hn','TGU','','active','TGU-0019',''),
('Cindy','Flores','produccion.tga@mpl.hn','TGU','Producción TGA','active','TGU-0020',''),
('Roberto','Lara','roberto.lara@mpl.hn','OS','','active','OS-0006',''),
('Rosana','Andino','rosana.andino@mpl.hn','TGU','','active','TGU-0022',''),
('Ruth','Flores','ruth.flores@mpl.hn','TGU','','active','TGU-0023',''),
('Sergio','Sabillon','sergio.sabillon@mpl.hn','SPS','','active','SPS-0013',''),
('Silvia','Paredes','silvia.paredes@mpl.hn','OS','','active','OS-0007',''),
('Suhany','Antunez','suhany.antunez@mpl.hn','SPS','','active','SPS-0014',''),
('Yessica','Nuñez Estrada','yessica.estrada@mpl.hn','CHL','','active','CHL-0002',''),
('Jesus','Hernandez','jesus.hernandez@mpl.hn','TGU','Reclamos','active','SPS-0015',''),
('Silvia','Pineda','reclamos.sps@mpl.hn','SPS','Reclamos','inactive','SPS-0016','Suspendida'),
('Noel','Aguirre','contabilidad@mpl.hn','TGU','Contabilidad','active','TGU-0017','');

-- Equipos
insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, anydesk, it_tag, notes)
select 'laptop','Lenovo','V15 G4 1RU','PF9XB5625013',580,'assigned',id,'1221936971','MPL5546149',''
from employees where email='auxiliardanos@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, anydesk, notes)
select 'laptop','Lenovo','V15 G4 1RU','PF9XB5626008',580,'assigned',id,'1831144930',''
from employees where email='suhany.antunez@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, notes)
select 'laptop','Lenovo','V15 G4 1RU','PF9XB5825013',580,'assigned',id,''
from employees where email='jesus.hernandez@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, notes)
select 'laptop','Lenovo','V15 G4 1RU','PF9XB5A31278',580,'assigned',id,''
from employees where email='reclamos.sps@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, it_tag, notes) values
('laptop','Lenovo','V15 G4 1RU','PF9XB5B01020',580,'available','TI-51','Spare Soporte IT'),
('laptop','Lenovo','V15 G4 ABP','PF9XB5C26004',580,'available','TI-53','Sin asignar');

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, anydesk, notes)
select 'laptop','Dell','Latitude 7410','GRV8Z33',950,'assigned',id,'1470437957',''
from employees where email='gloria.irias@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, anydesk, notes)
select 'laptop','Dell','Latitude 7410','2JQPR73',950,'assigned',id,'1080982994',''
from employees where email='kevin.murillo@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, notes)
select 'laptop','Dell','Latitude 7410','3GXXP73',950,'assigned',id,''
from employees where email='sergio.sabillon@mpl.hn';

insert into assets (type, brand, model, serie, purchase_price, status, assigned_to_id, notes)
select 'laptop','Dell','Inspiron 15 3510','HSGC4L3',600,'assigned',id,''
from employees where email='produccion.tga1@mpl.hn';

insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','C1G3573','assigned',id,'' from employees where email='karen.rodriguez@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','5CD4294ZZW','assigned',id,'' from employees where email='rosana.andino@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','5CD4294ZZ9','assigned',id,'' from employees where email='produccion.tga@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','8J4Y373','assigned',id,'' from employees where email='alicia.sierra@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','GMGBS73','assigned',id,'' from employees where email='cobros@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','HT9Z8L2','assigned',id,'' from employees where email='himelda.lopez@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','CQQD5L2','assigned',id,'' from employees where email='oficialsac1@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','BZYZZ53','assigned',id,'' from employees where email='nelson.hernandez@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','8FDQ5G3','assigned',id,'' from employees where email='reclamos.tgu@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','1YZK8L2','assigned',id,'' from employees where email='harold.sierra@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','9JDQDL','assigned',id,'' from employees where email='ruth.flores@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','5N3QQ73','assigned',id,'' from employees where email='olga.vargas@mpl.hn';
insert into assets (type, brand, model, serie, status, assigned_to_id, notes)
select 'laptop','HP','','2K392J3','assigned',id,'' from employees where email='cristiam.quintana@mpl.hn';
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
