CREATE TABLE "employee_companies" (
	"employee_id" varchar NOT NULL,
	"company_id" integer NOT NULL,
	CONSTRAINT "employee_companies_employee_id_company_id_pk" PRIMARY KEY("employee_id","company_id")
);
