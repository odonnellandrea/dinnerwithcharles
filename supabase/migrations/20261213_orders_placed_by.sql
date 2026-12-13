-- Who placed an order when it wasn't the customer themselves (the admin's "Order for customer"). Null = the customer.
alter table public."Orders" add column if not exists placed_by text;
