const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const path = require('path');
const dbConfig = require('./config');

const app = express();
const PORT = 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// MySQL Connection
const db = mysql.createConnection(dbConfig);

// Connect to MySQL
db.connect((err) => {
    if (err) {
        console.error('❌ MySQL Connection Failed:', err.message);
        console.log('\n💡 Check your MySQL credentials in config.js');
        return;
    }
    console.log('✅ Connected to MySQL Database: synqdb');
});

// ============================================
// USER ENDPOINTS
// ============================================

// Get all users
app.get('/api/users', (req, res) => {
    db.query('SELECT UserID, Name, Email, Country, AccountType, Status FROM user ORDER BY UserID', (err, results) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, data: results });
    });
});

// Get single user
app.get('/api/user/:id', (req, res) => {
    db.query('SELECT UserID, Name, Email, Country, AccountType, Status FROM user WHERE UserID = ?', [req.params.id], (err, result) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, data: result[0] });
    });
});

// Get all creators
app.get('/api/creators', (req, res) => {
    db.query('SELECT CreatorID, Name, Role, Region, Status FROM creator ORDER BY CreatorID', (err, results) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, data: results });
    });
});

// Get single creator with wallet
app.get('/api/creator/:id', (req, res) => {
    db.query(`SELECT c.*, w.Balance, w.Currency FROM creator c 
              JOIN wallet w ON c.CreatorID = w.CreatorID 
              WHERE c.CreatorID = ?`, [req.params.id], (err, result) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, data: result[0] });
    });
});

// Get all content
app.get('/api/content', (req, res) => {
    db.query('SELECT ContentID, Title, ContentType, PopularityScore FROM content ORDER BY PopularityScore DESC LIMIT 50', (err, results) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, data: results });
    });
});

// ============================================
// ACID TRANSACTIONS
// ============================================

// 1. ATOMICITY: Upgrade to Premium
app.post('/api/atomicity/upgrade', (req, res) => {
    const { user_id } = req.body;
    
    db.beginTransaction((err) => {
        if (err) return res.json({ success: false, error: err.message });
        
        db.query('UPDATE user SET AccountType = "Premium" WHERE UserID = ?', [user_id], (err1) => {
            if (err1) return db.rollback(() => res.json({ success: false, error: err1.message }));
            
            db.query('INSERT INTO user_subscription (StartDate, EndDate, Status, UserID, PlanID) VALUES (CURDATE(), DATE_ADD(CURDATE(), INTERVAL 1 MONTH), "Active", ?, 1401)', [user_id], (err2, result2) => {
                if (err2) return db.rollback(() => res.json({ success: false, error: err2.message }));
                
                const subId = result2.insertId;
                
                db.query('INSERT INTO payment (Amount, Method, PaymentDate, Status, SubscriptionID) VALUES (9.99, "Credit Card", NOW(), "Success", ?)', [subId], (err3) => {
                    if (err3) return db.rollback(() => res.json({ success: false, error: err3.message }));
                    
                    db.commit((err4) => {
                        if (err4) return db.rollback(() => res.json({ success: false, error: err4.message }));
                        res.json({ success: true, message: '✅ Atomicity Demo: User upgraded to Premium successfully! All 3 operations committed together.' });
                    });
                });
            });
        });
    });
});

// 2. CONSISTENCY: Stream with Royalty (70% rule)
app.post('/api/consistency/stream', (req, res) => {
    const { user_id, content_id, revenue = 0.0050 } = req.body;
    const royalty = revenue * 0.70;
    
    db.beginTransaction((err) => {
        if (err) return res.json({ success: false, error: err.message });
        
        db.query('INSERT INTO stream (Timestamp, DurationPlayed, CompletionPercent, DeviceType, RevenueGenerated, UserID, ContentID) VALUES (NOW(), 180, 100, "Web", ?, ?, ?)', [revenue, user_id, content_id], (err1, result1) => {
            if (err1) return db.rollback(() => res.json({ success: false, error: err1.message }));
            
            const streamId = result1.insertId;
            
            db.query('INSERT INTO royalty (AmountCalculated, StreamID) VALUES (?, ?)', [royalty, streamId], (err2) => {
                if (err2) return db.rollback(() => res.json({ success: false, error: err2.message }));
                
                db.commit((err3) => {
                    if (err3) return db.rollback(() => res.json({ success: false, error: err3.message }));
                    res.json({ success: true, data: { revenue, royalty, royalty_percent: 70 }, message: '✅ Consistency Demo: Stream recorded with 70% royalty rule maintained!' });
                });
            });
        });
    });
});

// 3. DURABILITY: Creator Payout
app.post('/api/durability/payout', (req, res) => {
    const { creator_id, amount } = req.body;
    
    db.beginTransaction((err) => {
        if (err) return res.json({ success: false, error: err.message });
        
        db.query('INSERT INTO settlement_batch (BatchDate, TotalAmount, Status) VALUES (CURDATE(), ?, "Processing")', [amount], (err1, result1) => {
            if (err1) return db.rollback(() => res.json({ success: false, error: err1.message }));
            
            const batchId = result1.insertId;
            
            db.query('SELECT WalletID FROM wallet WHERE CreatorID = ?', [creator_id], (err2, result2) => {
                if (err2) return db.rollback(() => res.json({ success: false, error: err2.message }));
                
                const walletId = result2[0].WalletID;
                
                db.query('UPDATE wallet SET Balance = Balance - ?, LastUpdated = NOW() WHERE CreatorID = ?', [amount, creator_id], (err3) => {
                    if (err3) return db.rollback(() => res.json({ success: false, error: err3.message }));
                    
                    db.query('INSERT INTO wallet_settlement (WalletID, BatchID, Amount) VALUES (?, ?, ?)', [walletId, batchId, amount], (err4) => {
                        if (err4) return db.rollback(() => res.json({ success: false, error: err4.message }));
                        
                        db.query('UPDATE settlement_batch SET Status = "Completed" WHERE BatchID = ?', [batchId], (err5) => {
                            if (err5) return db.rollback(() => res.json({ success: false, error: err5.message }));
                            
                            db.commit((err6) => {
                                if (err6) return db.rollback(() => res.json({ success: false, error: err6.message }));
                                res.json({ success: true, message: `✅ Durability Demo: Payout of $${amount} processed! Changes persisted.` });
                            });
                        });
                    });
                });
            });
        });
    });
});

// ============================================
// TRIGGER DEMONSTRATIONS
// ============================================

// TRIGGER 1: Block Inactive Users
app.post('/api/trigger/block-inactive', (req, res) => {
    const { user_id, content_id } = req.body;
    
    db.query('INSERT INTO stream (UserID, ContentID, DurationPlayed, CompletionPercent, DeviceType, RevenueGenerated) VALUES (?, ?, 180, 100, "Web", 0.0050)', [user_id, content_id], (err) => {
        if (err) {
            if (err.message.includes('inactive') || err.message.includes('Suspended')) {
                return res.json({ success: false, error: '🚫 TRIGGER 1 BLOCKED: User is Suspended or Inactive. Stream denied.', trigger: 'trg_block_inactive_stream' });
            }
            return res.json({ success: false, error: err.message });
        }
        res.json({ success: true, message: '✅ Stream created - User is Active', trigger: 'trg_block_inactive_stream (Not triggered - User Active)' });
    });
});

// TRIGGER 3: Auto-Expire Subscriptions
app.get('/api/trigger/expired-subscriptions', (req, res) => {
    db.query(`SELECT u.Name, us.SubscriptionID, us.EndDate, us.Status FROM user_subscription us 
              JOIN user u ON us.UserID = u.UserID WHERE us.Status = 'Expired'`, (err, results) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, data: results, trigger: 'trg_auto_expire_subscription' });
    });
});

// TRIGGER 4: Prevent Negative Balance
app.post('/api/trigger/prevent-negative', (req, res) => {
    const { creator_id, amount } = req.body;
    
    db.query('UPDATE wallet SET Balance = Balance - ? WHERE CreatorID = ?', [amount, creator_id], (err) => {
        if (err) {
            if (err.message.includes('negative')) {
                return res.json({ success: false, error: '🚫 TRIGGER 4 BLOCKED: Cannot set negative wallet balance!', trigger: 'trg_prevent_negative_balance' });
            }
            return res.json({ success: false, error: err.message });
        }
        res.json({ success: true, message: '✅ Withdrawal successful - Balance stayed non-negative', trigger: 'trg_prevent_negative_balance (Not triggered)' });
    });
});

// View Trigger Log
app.get('/api/trigger/logs', (req, res) => {
    db.query('SELECT * FROM trigger_log ORDER BY LogID DESC LIMIT 30', (err, results) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, data: results });
    });
});

// ============================================
// ISOLATION CONFLICT DEMONSTRATIONS
// ============================================

// CONFLICT 1: Dirty Read (WR Conflict)
app.post('/api/conflict/dirty-read', (req, res) => {
    const results = {};
    
    db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, initial) => {
        results.initial_balance = initial[0].Balance;
        
        // Start transaction, update but don't commit
        db.beginTransaction((err) => {
            db.query('UPDATE wallet SET Balance = Balance + 1000 WHERE CreatorID = 101', (err) => {
                // Dirty read - reading uncommitted
                db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, dirty) => {
                    results.dirty_read_value = dirty[0].Balance;
                    
                    // Rollback
                    db.rollback(() => {
                        db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, final) => {
                            results.final_balance = final[0].Balance;
                            results.problem = 'T2 read uncommitted data that never existed!';
                            results.conflict_type = 'Dirty Read (WR Conflict)';
                            res.json({ success: true, data: results });
                        });
                    });
                });
            });
        });
    });
});

// CONFLICT 2: Lost Update (WW Conflict)
app.post('/api/conflict/lost-update', (req, res) => {
    // Reset
    db.query('UPDATE wallet SET Balance = 5000 WHERE CreatorID = 101', () => {
        db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, initial) => {
            const initial_balance = initial[0].Balance;
            
            // T1 reads
            db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, t1_read_result) => {
                const t1_read = t1_read_result[0].Balance;
                
                // T1 updates (+500)
                db.query('UPDATE wallet SET Balance = 5500 WHERE CreatorID = 101', () => {
                    
                    // T2 reads (concurrent - same as T1's initial read)
                    const t2_read = t1_read;
                    
                    // T2 updates (+300)
                    db.query('UPDATE wallet SET Balance = 5300 WHERE CreatorID = 101', () => {
                        
                        db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, final) => {
                            const final_balance = final[0].Balance;
                            
                            const results = {
                                initial_balance,
                                t1_read,
                                t2_read,
                                t1_update: 5500,
                                t2_update: 5300,
                                final_balance,
                                expected_if_serial: 5800,
                                problem: "T1's +500 update was LOST!",
                                conflict_type: 'Lost Update (WW Conflict)'
                            };
                            res.json({ success: true, data: results });
                        });
                    });
                });
            });
        });
    });
});

// CONFLICT 3: Unrepeatable Read (RW Conflict)
app.post('/api/conflict/unrepeatable-read', (req, res) => {
    // Reset
    db.query('UPDATE wallet SET Balance = 5000 WHERE CreatorID = 101', () => {
        db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, initial) => {
            const initial_balance = initial[0].Balance;
            
            // T1 first read
            db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, first) => {
                const first_read = first[0].Balance;
                
                // T2 updates in between
                db.query('UPDATE wallet SET Balance = Balance + 100 WHERE CreatorID = 101', () => {
                    
                    // T1 second read - different value!
                    db.query('SELECT Balance FROM wallet WHERE CreatorID = 101', (err, second) => {
                        const second_read = second[0].Balance;
                        
                        const results = {
                            initial_balance,
                            first_read,
                            second_read,
                            difference: second_read - first_read,
                            problem: 'Same query returned different values during transaction!',
                            conflict_type: 'Unrepeatable Read (RW Conflict)'
                        };
                        res.json({ success: true, data: results });
                    });
                });
            });
        });
    });
});

// ============================================
// SQL QUERIES (All 15 from your list)
// ============================================

app.get('/api/queries/all', (req, res) => {
    const queries = {
        q1: "SELECT Name, Email, Country FROM user WHERE Country = 'India' AND AccountType = 'Premium' AND Status = 'Active'",
        q2: "SELECT CampaignName, Budget, CostPerImpression FROM advertisement WHERE TargetRegion = 'Global' AND CostPerImpression > 0.01 ORDER BY Budget DESC",
        q3: "SELECT DISTINCT Language FROM content WHERE Language IS NOT NULL",
        q4: "SELECT c.Name, w.Balance, w.Currency FROM creator c JOIN wallet w ON c.CreatorID = w.CreatorID ORDER BY w.Balance DESC",
        q5: "SELECT u.Name, d.DeviceType, d.OS FROM user u JOIN device d ON u.UserID = d.UserID",
        q6: "SELECT ps.Title AS SeriesName, c.Name AS CreatorName, ps.Status FROM podcast_series ps JOIN creator c ON ps.CreatorID = c.CreatorID",
        q7: "SELECT u.Name, u.Email, us.EndDate FROM user u JOIN user_subscription us ON u.UserID = us.UserID WHERE us.Status = 'Expired'",
        q8: "SELECT Title, PopularityScore FROM content WHERE ContentType = 'Music' ORDER BY PopularityScore DESC LIMIT 5",
        q9: "SELECT c.Title, COUNT(s.StreamID) AS PlayCount FROM content c LEFT JOIN stream s ON c.ContentID = s.ContentID GROUP BY c.Title LIMIT 10",
        q10: "SELECT a.Name, SUM(ai.RevenueGenerated) AS TotalAdRevenue FROM advertiser a JOIN advertisement ad ON a.AdvertiserID = ad.AdvertiserID JOIN ad_impression ai ON ad.AdID = ai.AdID GROUP BY a.Name",
        q11: "SELECT ContentType, AVG(Duration) AS AverageDuration FROM content GROUP BY ContentType",
        q12: "SELECT UserID, COUNT(DeviceID) AS DeviceCount FROM device GROUP BY UserID HAVING COUNT(DeviceID) > 1",
        q13: "SELECT Name, Role, ExperienceYears, Region FROM creator WHERE Status = 'Approved' AND ExperienceYears >= 10 ORDER BY ExperienceYears DESC",
        q14: "SELECT Name, Price FROM subscription_plan WHERE Price = (SELECT MAX(Price) FROM subscription_plan)",
        q15: "SELECT BatchID, SUM(Amount) AS TotalBatchPayout FROM wallet_settlement GROUP BY BatchID"
    };
    
    const results = {};
    let completed = 0;
    const total = Object.keys(queries).length;
    
    for (const [key, sql] of Object.entries(queries)) {
        db.query(sql, (err, result) => {
            if (err) {
                results[key] = { error: err.message };
            } else {
                results[key] = result;
            }
            completed++;
            if (completed === total) {
                res.json({ success: true, data: results });
            }
        });
    }
});

// ============================================
// TABLE DATA VIEWER
// ============================================

app.get('/api/table/:tableName', (req, res) => {
    const { tableName } = req.params;
    const allowedTables = ['user', 'creator', 'content', 'stream', 'wallet', 'advertisement', 'ad_impression', 'subscription_plan', 'user_subscription', 'payment', 'royalty', 'settlement_batch', 'wallet_settlement', 'album', 'music_track', 'podcast_series', 'podcast_episode', 'audiobook', 'audiobook_chapter', 'live_session', 'genre', 'device', 'playlist', 'follow', 'contributor', 'advertiser', 'trigger_log'];
    
    if (!allowedTables.includes(tableName)) {
        return res.json({ success: false, error: 'Invalid table name' });
    }
    
    db.query(`SELECT * FROM ${tableName} LIMIT 50`, (err, results) => {
        if (err) return res.json({ success: false, error: err.message });
        res.json({ success: true, data: results });
    });
});

// ============================================
// START SERVER
// ============================================

app.listen(PORT, () => {
    console.log(`\n🚀 Synq UI Server is running!`);
    console.log(`📍 Open: http://localhost:${PORT}`);
    console.log(`\n📊 Features Available:`);
    console.log(`   - All 4 Triggers`);
    console.log(`   - All 3 ACID Transactions`);
    console.log(`   - All 3 Isolation Conflicts`);
    console.log(`   - All 15 SQL Queries`);
    console.log(`   - All Tables Viewer\n`);
});