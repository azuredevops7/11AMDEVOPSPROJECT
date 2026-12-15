const { db, applySchema } = require('./db');
applySchema();

const products = [
  ['Wireless Headphones','Comfortable wireless headphones with clear sound and rechargeable battery.',79.99,'Electronics','https://images.unsplash.com/photo-1505740420928-5e560c06d30d?auto=format&fit=crop&w=800&q=80',25,4.7],
  ['Smart Watch','Activity tracking, notifications, and daily timekeeping.',129.99,'Electronics','https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=800&q=80',18,4.5],
  ['Portable Speaker','Compact Bluetooth speaker for music at home or outdoors.',49.50,'Electronics','https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?auto=format&fit=crop&w=800&q=80',30,4.4],
  ['USB-C Power Bank','Portable charging for phones and small USB-C devices.',34.99,'Electronics','https://images.unsplash.com/photo-1609592806596-b43bada5e1a3?auto=format&fit=crop&w=800&q=80',40,4.6],
  ['Classic T-Shirt','Soft everyday T-shirt with a comfortable regular fit.',18.99,'Clothing','https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=800&q=80',50,4.3],
  ['Denim Jacket','Versatile denim jacket with button fastening and pockets.',64.99,'Clothing','https://images.unsplash.com/photo-1543076447-215ad9ba6923?auto=format&fit=crop&w=800&q=80',20,4.8],
  ['Running Shoes','Lightweight shoes with breathable mesh and cushioned soles.',74.50,'Clothing','https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=800&q=80',22,4.6],
  ['Everyday Backpack','Practical backpack with padded compartment and pockets.',39.99,'Accessories','https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=800&q=80',35,4.7],
  ['Modern Wall Clock','Simple silent wall clock for a study or bedroom.',22.00,'Accessories','https://images.unsplash.com/photo-1501139083538-0139583c060f?auto=format&fit=crop&w=800&q=80',28,4.2],
  ['Travel Mug','Insulated mug that keeps warm drinks comfortable.',16.50,'Accessories','https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=800&q=80',45,4.5],
  ['Web Design Basics','Beginner guide to HTML, CSS, and responsive design.',27.99,'Books','https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&w=800&q=80',32,4.9],
  ['JavaScript for Beginners','Learn JavaScript fundamentals through clear examples.',31.50,'Books','https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&w=800&q=80',36,4.8],
  ['Laptop Stand','Adjustable aluminum stand for laptops and tablets.',42.99,'Electronics','https://images.unsplash.com/photo-1525547719571-a2d4ac8945e2?auto=format&fit=crop&w=800&q=80',15,4.6],
  ['Cotton Hoodie','Warm cotton hoodie with a soft inner lining.',48.99,'Clothing','https://images.unsplash.com/photo-1556821840-3a63f95609a7?auto=format&fit=crop&w=800&q=80',24,4.7]
];

const existingProducts = db.prepare('SELECT COUNT(*) AS count FROM products').get().count;
if (existingProducts > 0) {
  const updateImages = db.prepare(`
    UPDATE products SET image_url = ?
    WHERE name = ? AND (image_url IS NULL OR image_url = '')
  `);
  const updateMissingImages = db.transaction(() => {
    let updated = 0;
    for (const product of products) {
      updated += updateImages.run(product[4], product[0]).changes;
    }
    return updated;
  });
  const updated = updateMissingImages();
  console.log(updated
    ? `Updated image URLs for ${updated} existing products.`
    : `Seed skipped: database already contains ${existingProducts} products.`);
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
