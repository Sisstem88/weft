# Weft Plain-English Guide & Real-World Tracker Examples

This guide explains every setting in **Weft's Builder** without technical jargon, shows what `v_<slug>` means, and gives you five complete, real-world tracker setups (**Inventory**, **Sales**, **RMA**, **Coaching**, and **Disciplinary**) plus how to link them together.

---

## 1. What Does `v_<slug>` Under the Tracker Name Mean?

When you create a tracker called **"Sales Log"**, Weft shows something like `v_sales_log` underneath the name.

* **`slug`** = a clean, computer-friendly version of your tracker's name (all lowercase, underscores instead of spaces — e.g. `"Sales Log"` becomes `sales_log`).
* **`v_`** = stands for **View** (a live, automatically updated spreadsheet/table inside Weft's built-in database).

**Why does it exist?**
Every time you add or change fields in your tracker, Weft automatically maintains a clean, ready-to-analyse table named `v_sales_log`. It also automatically looks up any linked **Entities** (so instead of showing an internal ID like `ent_staff_01`, the view shows the real person's name!).

**Do you need to touch it?**
No! For day-to-day tracking you can ignore it completely. You only ever type `v_sales_log` if you want to run a custom report in **SQL & Parallax**, or if you ask **Loom** (your local AI) to analyse your trackers.

---

## 2. Field Inspector — Every Setting Explained

When you click a field (column) in **Builder → Schema**, the **Field Inspector** opens on the right. Here is what every option means in plain English:

### A. `TYPE` (What kind of data goes in this column?)

| Type | Plain-English Meaning | Everyday Examples |
| :--- | :--- | :--- |
| **`text`** | Short single-line text | SKU code, Order #, Customer Name, Serial Number |
| **`textarea`** | Long multi-line notes or paragraphs | Coaching notes, Fault description, Meeting summary |
| **`number`** | Any whole number or decimal | Quantity (`12`), Price (`49.99`), Score (`4.5`), Hours (`1.5`) |
| **`boolean`** | Simple Yes / No (True / False) toggle | Paid?, Warranty Valid?, Follow-up Required?, Signed Off? |
| **`date`** | Calendar date only (`YYYY-MM-DD`) | Sale Date, Purchase Date, Review Due Date |
| **`datetime`** | Exact date **and** time | Incident Timestamp, Dispatch Time, Call Logged At |
| **`select`** | Fixed list of choices/categories (dropdown or pills) | Status (`Open`, `Closed`), Priority (`Low`, `High`), Department |
| **`entity_ref`** | **Link to a Shared Entity** (the "weaving" superpower!) | Staff Member, Product, Supplier, Customer, Device |

> **Tip on `entity_ref`:** Whenever the *same* person, product, customer, or device will appear in more than one tracker (or repeatedly in the same tracker), use **`entity_ref`** instead of `text`. That prevents typos (like `"J. Smith"` vs `"John Smith"`) and automatically builds a combined timeline across all your trackers!

---

### B. `INPUT STYLE` (How does the field look when you type an entry?)

| Input Style | Plain-English Meaning | Best Used For |
| :--- | :--- | :--- |
| **`auto`** | Let Weft choose the smartest control automatically | **Recommended default** for almost every field |
| **`text`** | Standard single-line typing box | Short text, codes, numbers |
| **`textarea`** | Taller multi-line box | Notes, descriptions, action plans |
| **`checkbox`** | Single tick-box | `boolean` fields (e.g. *Manager Approved*) |
| **`radio_pills`** | Row of clickable coloured buttons (1 click, no dropdown) | `select` fields with **2–5 choices** (e.g. `Low` / `Medium` / `High`, or `Pass` / `Fail`) |
| **`combobox`** | Searchable dropdown (type to filter) | `select` fields with **6+ choices**, or `entity_ref` fields (e.g. searching 50 staff members or 200 products) |

---

### C. Other Field Inspector Settings

* **Field Key:** The internal column name (e.g. `unit_price`). Weft generates this automatically from your **Label** (`Unit Price`). You rarely need to change it.
* **Placeholder:** The faint example hint text shown inside an empty box before you type (e.g. `"e.g. SKU-1042"` or `"Enter root cause and next steps..."`). It is **not** saved as real data — it's purely a visual prompt for whoever is filling out the form.
* **Required:** Tick this if a record **cannot** be saved while this field is blank (e.g. `Order Number`, `Staff Member`, `Date`).
* **Sticky Default:** Keeps the **last value you entered** pre-filled for the next entry!
  * *Real-world example:* If you are logging 30 inventory items all arriving in `"Warehouse A"` today, tick **Sticky Default** on `Location` — you type `"Warehouse A"` once, and the next 29 entries have it ready automatically.
* **Unique constraint:** Stops duplicate entries with the exact same value.
  * *Real-world example:* Tick **Unique constraint** on `RMA Code`, `Invoice Number`, or `Serial Number` so nobody accidentally logs `RMA-2045` twice.
* **Entity Type** *(only shown when Type = `entity_ref`)*: Names the shared directory this field links to (e.g. `staff`, `product`, `customer`, `device`). Any other tracker that uses the **exact same Entity Type name** automatically weaves together with this tracker!
* **Min / Max** *(only shown when Type = `number`)*: Sets the lowest and highest allowed number (e.g. `Min: 0` on Quantity so stock can't go negative, or `Min: 1, Max: 5` on a Coaching Rating).
* **Regex Pattern** *(only shown when Type = `text` / `textarea`)*: Short for **Regular Expression** — an optional formatting rule that forces text to match a strict code pattern. **Leave this blank** unless you want Weft to reject typos in structured IDs!
  * *Useful copy-paste Regex examples:*
    * `^RMA-\d{4}$` → Must be `RMA-` followed by exactly 4 digits (e.g. `RMA-1042`).
    * `^INV-\d{4,}$` → Must be `INV-` followed by at least 4 digits (e.g. `INV-00981`).
    * `^SKU-[A-Z]{2,4}-\d{3}$` → Must look like `SKU-CAM-014`.
    * `^[^@\s]+@[^@\s]+\.[^@\s]+$` → Must look like a valid email address.
* **Options (`value`, `label`, `tone`, `marker`)** *(only shown when Type = `select`)*:
  * **Value:** Clean internal code (e.g. `in_progress`).
  * **Label:** What humans see on screen (e.g. `In Progress`).
  * **Tone:** Colour mood (`neutral`, `accent`, `positive` green, `warning` amber, `danger` red).
  * **Marker:** Small geometric shape (`circle`, `triangle`, `square`, `diamond`, `cross`) so statuses are still crystal-clear for colourblind users or printed reports.

---

## 3. Presets & Import Tab Explained

### Quick-Log Presets
Presets are **one-click templates** for entries you log over and over again. Each preset can be bound to a keyboard shortcut (`Alt+1` through `Alt+9`) on the **Trackers** screen.

* *Example (RMA Tracker):* Create Preset `1` called **"Standard Warranty Intake"** that automatically fills `Status = Intake`, `Warranty Valid = true`, and `Priority = Medium`. Pressing `Alt+1` pre-fills those three fields so you only type the serial number and fault note.
* *Example (Coaching Tracker):* Create Preset `1` called **"Weekly 1:1 Check-In"** that pre-fills `Session Type = Weekly 1:1` and `Follow-Up Needed = false`.

### Spreadsheet Import (`.csv`, `.xlsx`, `.xls`)
If you already have data in Excel or Google Sheets:
1. Drop your `.csv` or `.xlsx` file into **Builder → Presets & Import**.
2. Weft scans your columns and **guesses the best Field Type** for each one (numbers, dates, dropdown options, etc.).
3. Review or tweak any column types, choose **Create New Tracker** (or **Append to Existing Tracker**), and click **Import**.
4. Your spreadsheet is instantly converted into a structured Weft tracker with full audit history and its own `v_<slug>` database view.

---

## 4. SQL & Parallax Tab Explained

### Read-Only SQL Query
This lets you ask questions across **one or multiple trackers at once** using standard SQL (it is strictly read-only, so you can never accidentally delete or corrupt data here).

* *Simple example (filter high-value sales):*
  ```sql
  SELECT sale_date, customer_name, total_gbp
  FROM v_sales_log
  WHERE total_gbp >= 500
  ORDER BY sale_date DESC
  ```
* *Joining two trackers together (Staff Coaching vs Disciplinary):*
  ```sql
  SELECT
    c.staff_member_name,
    COUNT(DISTINCT c.record_id) AS coaching_sessions,
    COUNT(DISTINCT d.record_id) AS disciplinary_cases
  FROM v_coaching_log c
  LEFT JOIN v_disciplinary_log d
    ON c.staff_member = d.staff_member
  GROUP BY c.staff_member_name
  ```
*(And remember: you don't even have to write SQL by hand — you can just ask **Loom** in plain English and Loom will query your Weft views via MCP!)*

### Stage for Parallax (`.parquet` Export)
Clicking **Stage for Parallax** runs your SQL query and saves the clean result as a fast, compressed **`.parquet`** analytics file into your shared staging folder (`~/.local/share/sisstem88/parallax-staging/`).

You can then open that file in **Parallax BI** (or ask Loom to load it) to build interactive charts, KPI cards, and star-schema dashboards without manually exporting/re-importing CSVs.

---

## 5. Five Real-World Tracker Examples (and How They Weave Together)

Notice how reusing the same **`Entity Type`** names (`product`, `customer`, `staff`) links separate trackers into one connected system.

### Example 1: Inventory Tracker (`v_inventory`)
*Track stock items, warehouse locations, reorder levels, and suppliers.*

| Label | Type | Input Style | Key Settings |
| :--- | :--- | :--- | :--- |
| **SKU** | `text` | `text` | Required, **Unique**, Placeholder: `SKU-001` |
| **Product** | `entity_ref` | `combobox` | Required, Entity Type: **`product`** |
| **Supplier** | `entity_ref` | `combobox` | Entity Type: **`supplier`** |
| **Category** | `select` | `combobox` | Options: `Hardware`, `Consumables`, `Accessories`, `Spares` |
| **Quantity in Stock** | `number` | `auto` | Required, Min: `0` |
| **Reorder Point** | `number` | `auto` | Min: `0`, Default: `5` |
| **Warehouse Location** | `text` | `text` | **Sticky Default**, Placeholder: `Aisle 3 / Bin B` |
| **Stock Status** | `select` | `radio_pills` | `In Stock` (positive), `Low Stock` (warning), `Out of Stock` (danger) |

* **Suggested Preset (`Alt+1`):** *Restock Delivery* → `Stock Status = In Stock`.

---

### Example 2: Sales Tracker (`v_sales_log`)
*Log orders, link them to the same `product`, `customer`, and `staff` entities, and track payment status.*

| Label | Type | Input Style | Key Settings |
| :--- | :--- | :--- | :--- |
| **Order Number** | `text` | `text` | Required, **Unique**, Regex: `^ORD-\d{4,}$`, Placeholder: `ORD-1001` |
| **Sale Date** | `date` | `auto` | Required, **Sticky Default** |
| **Customer** | `entity_ref` | `combobox` | Required, Entity Type: **`customer`** |
| **Product** | `entity_ref` | `combobox` | Required, Entity Type: **`product`** *(weaves with Inventory & RMA!)* |
| **Sales Rep** | `entity_ref` | `combobox` | Entity Type: **`staff`** *(weaves with Coaching!)* |
| **Quantity** | `number` | `auto` | Required, Min: `1` |
| **Total Value (GBP)** | `number` | `auto` | Required, Min: `0` |
| **Payment Status** | `select` | `radio_pills` | `Paid` (positive), `Invoiced` (warning), `Overdue` (danger), `Refunded` (neutral) |

* **Suggested Preset (`Alt+1`):** *Direct Card Sale* → `Payment Status = Paid`, `Quantity = 1`.

---

### Example 3: RMA / Returns & Repairs (`v_rma_cases`)
*Track faulty returns linked directly to the same `customer`, `product`, and `staff` entities.*

| Label | Type | Input Style | Key Settings |
| :--- | :--- | :--- | :--- |
| **RMA Code** | `text` | `text` | Required, **Unique**, Regex: `^RMA-\d{4}$`, Placeholder: `RMA-2041` |
| **Customer** | `entity_ref` | `combobox` | Required, Entity Type: **`customer`** *(weaves with Sales!)* |
| **Product** | `entity_ref` | `combobox` | Required, Entity Type: **`product`** *(weaves with Inventory & Sales!)* |
| **Assigned Technician** | `entity_ref` | `combobox` | Entity Type: **`staff`** |
| **Received Date** | `date` | `auto` | Required |
| **Under Warranty?** | `boolean` | `checkbox` | — |
| **Severity** | `select` | `radio_pills` | `Low` (neutral), `Medium` (warning), `Critical` (danger) |
| **Case Status** | `select` | `radio_pills` | `Intake` (neutral), `Diagnosing` (accent), `Repaired` (positive), `Replaced` (positive), `Rejected` (danger) |
| **Fault Notes** | `textarea` | `textarea` | Placeholder: `Describe reported fault and diagnostic findings...` |

* **Weaving payoff:** Click any **Customer** or **Product** in **Entities** and you immediately see their Sales orders *and* RMA history in one timeline!

---

### Example 4: Staff Coaching Log (`v_coaching_log`)
*Track 1:1 coaching sessions, goals, progress scores, and follow-up dates.*

| Label | Type | Input Style | Key Settings |
| :--- | :--- | :--- | :--- |
| **Session Date** | `date` | `auto` | Required, **Sticky Default** |
| **Team Member** | `entity_ref` | `combobox` | Required, Entity Type: **`staff`** *(weaves with Sales, RMA & Disciplinary!)* |
| **Coach / Manager** | `entity_ref` | `combobox` | Required, Entity Type: **`staff`** *(you can have two `staff` refs on one tracker!)* |
| **Focus Area** | `select` | `combobox` | `Product Knowledge`, `Communication`, `Process Compliance`, `Leadership`, `Time Management` |
| **Progress Rating** | `number` | `auto` | Min: `1`, Max: `5`, Placeholder: `1–5` |
| **Outcome** | `select` | `radio_pills` | `On Track` (positive), `Needs Support` (warning), `Action Plan` (danger) |
| **Follow-Up Required?** | `boolean` | `checkbox` | — |
| **Next Review Date** | `date` | `auto` | — |
| **Session Notes & Actions** | `textarea` | `textarea` | Placeholder: `Key discussion points, agreed actions, and support provided...` |

* **Suggested Preset (`Alt+1`):** *Weekly 1:1* → `Outcome = On Track`, `Follow-Up Required = false`.

---

### Example 5: Disciplinary & HR Case Log (`v_disciplinary_log`)
*Maintain an auditable, timestamped record of formal HR/disciplinary stages linked to the same `staff` directory.*

| Label | Type | Input Style | Key Settings |
| :--- | :--- | :--- | :--- |
| **Case Reference** | `text` | `text` | Required, **Unique**, Regex: `^HR-\d{4}$`, Placeholder: `HR-0102` |
| **Incident Date** | `date` | `auto` | Required |
| **Employee** | `entity_ref` | `combobox` | Required, Entity Type: **`staff`** *(weaves directly with Coaching Log!)* |
| **Lead Manager** | `entity_ref` | `combobox` | Required, Entity Type: **`staff`** |
| **Category** | `select` | `combobox` | `Attendance`, `Conduct`, `Performance`, `Health & Safety`, `Policy Breach` |
| **Stage** | `select` | `radio_pills` | `Informal Note` (neutral), `Verbal Warning` (warning), `Written Warning` (warning), `Final Warning` (danger), `Resolved` (positive) |
| **Expiry / Review Date** | `date` | `auto` | — |
| **Employee Acknowledged?** | `boolean` | `checkbox` | — |
| **Summary & Evidence** | `textarea` | `textarea` | Placeholder: `Factual summary, dates, witnesses, and agreed improvement criteria...` |

* **Weaving payoff:** Because **Coaching Log** and **Disciplinary Log** both use `Entity Type: staff`, clicking an employee in **Entities** gives a single, objective chronological timeline of every coaching session, support action, and formal HR stage — with every edit permanently logged in Weft's **Audit** tab!
