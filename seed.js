const { db, applySchema } = require('./db');
applySchema();

const products = [
  ['Wireless Headphones','Comfortable wireless headphones with clear sound and rechargeable battery.',79.99,'Electronics','',25,4.7],
  ['Smart Watch','Activity tracking, notifications, and daily timekeeping.',129.99,'Electronics','',18,4.5],
  ['Portable Speaker','Compact Bluetooth speaker for music at home or outdoors.',49.50,'Electronics','',30,4.4],
  ['USB-C Power Bank','Portable charging for phones and small USB-C devices.',34.99,'Electronics','',40,4.6],
  ['Classic T-Shirt','Soft everyday T-shirt with a comfortable regular fit.',18.99,'Clothing','',50,4.3],
  ['Denim Jacket','Versatile denim jacket with button fastening and pockets.',64.99,'Clothing','',20,4.8],
  ['Running Shoes','Lightweight shoes with breathable mesh and cushioned soles.',74.50,'Clothing','',22,4.6],
  ['Everyday Backpack','Practical backpack with padded compartment and pockets.',39.99,'Accessories','',35,4.7],
  ['Modern Wall Clock','Simple silent wall clock for a study or bedroom.',22.00,'Accessories','',28,4.2],
  ['Travel Mug','Insulated mug that keeps warm drinks comfortable.',16.50,'Accessories','',45,4.5],
  ['Web Design Basics','Beginner guide to HTML, CSS, and responsive design.',27.99,'Books','',32,4.9],
  ['JavaScript for Beginners','Learn JavaScript fundamentals through clear examples.',31.50,'Books','',36,4.8],
  ['Laptop Stand','Adjustable aluminum stand for laptops and tablets.',42.99,'Electronics','',15,4.6],
  ['Cotton Hoodie','Warm cotton hoodie with a soft inner lining.',48.99,'Clothing','',24,4.7]
];

const existingProducts = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
if (existingProducts > 0) {
  console.log(`Seed skipped: database already contains ${existingProducts} products.`);
  db.close();
} else {
  const transaction = db.transaction(() => {
    const insert = db.prepare('INSERT INTO products(name, description, price, category, image_url, stock, rating) VALUES (?,?,?,?,?,?,?)');
    products.forEach(product => insert.run(...product));
  });
  transaction();
  console.log(`Seeded ${products.length} products.`);
  db.close();
}
