# EShop: online store with cash on delivery

A complete small online store: customer accounts, product catalog, cart, cash-on-delivery checkout, order tracking and an admin panel.
Every feature comes from a Jira story in project **QA Testing (KAN)**, Epics KAN-4, KAN-12, KAN-13, KAN-14 and KAN-15.

It uses **only what comes with Node.js** (web server, SQLite database, password hashing). There is nothing to install with npm.

## Start it (Windows)

**Easiest:** double-click **start-store** in this folder. It starts the store and opens your browser. Keep the black window open while you use the store.

Or from PowerShell:

You need **Node.js 22.13 or newer** (you have v26, which works).

1. Open **PowerShell** in this folder (in File Explorer: click the address bar, type `powershell`, press Enter).
2. Run:
   ```
   npm start
   ```
3. Open **http://localhost:3000** in your browser.

The first start creates:
- the database: `data\eshop.db`
- sample categories and products
- an **admin account**. Its email and password are printed in PowerShell and saved in `data\admin-login.txt`. Log in, change the password (My account → Change password), then delete that file.

Stop the store with **Ctrl + C**.

| Command | What it does |
|---|---|
| `npm start` | Start the store |
| `npm run dev` | Start and restart automatically when you edit a file |
| `npm run reset` | Delete the database and emails to start fresh (stop the store first) |

## Marketplace sellers (Epic KAN-35)

Other people can sell in your store:

1. A customer opens **My account → Become a seller** and sends a shop name, description and phone.
2. The admin opens **Admin → Sellers** to approve or reject the application. Later the admin can suspend the seller, which hides all their products, or reactivate them.
3. An approved seller sees **My shop** at the top. From there they add and edit **their own** products and stock, see orders that contain their products (only their items), mark their items **Ready**, and see their sales.
4. Shoppers see **"Sold by …"** on each product, can open the seller's shop page, and find a **Shops** list on the home page.

The store (admin) still delivers every order, collects the cash and changes the order status.

## Online version (always available)

The code lives on GitHub (private repository `5it00/eshop`). The online store runs on **Railway**, which redeploys automatically every time the code on GitHub changes.

Railway settings:

| Setting | Value |
|---|---|
| Volume | mounted at `/data` (keeps the database between restarts and updates) |
| `DB_PATH` | `/data/eshop.db` |
| `OUTBOX_DIR` | `/data/outbox` |
| `UPLOAD_DIR` | `/data/uploads` (uploaded product photos; defaults to an `uploads` folder next to the database) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | your admin login, used only on the very first start |
| `REQUIRE_ADMIN_PASSWORD` | `1` (refuses to start without an admin password) |
| `BASE_URL` | the public address Railway gives you, starting with `https://` |

The online store and the copy on your PC have **separate databases**.

## Product photos (KAN-49)

Every sample product has its own picture (`public/img/products`). Admins and sellers can upload up to 5 photos at a time (JPG, PNG, WEBP or GIF, max 2 MB each) on the product form. Uploaded photos are saved in `data/uploads` with random names and are not uploaded to GitHub.

## Emails

No real email is sent. Each email (password reset links, order confirmations) is saved as a text file in the **`outbox`** folder. Open the newest file to click a reset link.

## Admin area

Log in with the admin account, then click **Admin** at the top. From there you can manage:
- orders and their status (New → Confirmed → Shipped → Delivered, or Cancelled)
- products, categories and stock
- customers
- settings: delivery fee, free-delivery amount, low-stock limit and currency symbol

## Settings you can change (environment variables)

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | 3000 | Port the store runs on |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | admin@eshop.local / random | Used only when the first admin is created |
| `MAIL_FAIL` | off | Set to `1` to pretend email is broken (for testing KAN-26) |

Example in PowerShell: `$env:PORT=4000; npm start`

## Where things are

| Path | Contents | Jira |
|---|---|---|
| `server.js` | Starts the store | |
| `src/app.js` | Pages router, sessions, security checks, admin-only rule | KAN-29 |
| `src/db.js` | Database tables and store settings | |
| `src/routes/accounts.js` | Sign up, log in/out, reset and change password, profile, addresses | KAN-5 to KAN-11 |
| `src/routes/catalog.js` | Home, categories, search, filters, product page, cart | KAN-16 to KAN-23 |
| `src/cart.js` | Cart totals, delivery fee, cart merge at login | KAN-22, KAN-23 |
| `src/routes/checkout.js` | Checkout, placing orders, order history, cancelling | KAN-24 to KAN-28 |
| `src/orders.js` | Allowed status changes, restocking on cancel | KAN-28, KAN-33 |
| `src/routes/admin.js` | Admin dashboard, products, categories, stock, orders, customers, settings | KAN-29 to KAN-34 |
| `src/routes/sellers.js` | Seller applications, seller dashboard, shop pages, admin Sellers page | KAN-36 to KAN-41 |
| `src/productForm.js` | Product form and checks shared by admin and sellers | KAN-30, KAN-38 |
| `src/mailer.js` | Saves emails to `outbox/` and logs failures | KAN-26 |
| `public/` | Styles and pictures | |

## Choices made where the stories left room

- **Product photos** are links (one per line), not file uploads. A link must start with `https://` or `/` (for files in `public/`). Products without a photo get a placeholder picture.
- **Default address:** the default address can't be deleted. Choose another default first, as KAN-10 says.
- **Checkout** asks guests to log in or sign up first. Their cart is kept.
- **Prices** are stored in cents, so totals never have rounding errors.
- **Times** in order histories are shown in UTC.

## Security built in

- Passwords are hashed with scrypt.
- Sessions use HttpOnly cookies and a new session at every login.
- Every form has a CSRF token.
- All text shown on pages is escaped, and all database queries are parameterized.
- Admin pages require the admin role.
- Login pauses for 15 minutes after 5 failed attempts.
- Password reset links are single-use and expire after 1 hour.
