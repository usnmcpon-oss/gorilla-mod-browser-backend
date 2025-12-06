// server.js - Simple Express backend for Gorilla Tag mod hosting
const express = require('express');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
const fs = require('fs').promises;
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());

// Create required directories
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const DATA_FILE = path.join(__dirname, 'mods.json');

// Initialize directories and data file
async function initialize() {
    try {
        await fs.mkdir(UPLOAD_DIR, { recursive: true });
        try {
            await fs.access(DATA_FILE);
        } catch {
            await fs.writeFile(DATA_FILE, JSON.stringify([]));
        }
    } catch (error) {
        console.error('Initialization error:', error);
    }
}

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: async (req, file, cb) => {
        cb(null, UPLOAD_DIR);
    },
    filename: (req, file, cb) => {
        const uniqueId = crypto.randomBytes(8).toString('hex');
        const ext = path.extname(file.originalname);
        cb(null, `${uniqueId}${ext}`);
    }
});

const upload = multer({
    storage: storage,
    fileFilter: (req, file, cb) => {
        if (path.extname(file.originalname).toLowerCase() === '.dll') {
            cb(null, true);
        } else {
            cb(new Error('Only .dll files are allowed'));
        }
    },
    limits: {
        fileSize: 50 * 1024 * 1024 // 50MB limit
    }
});

// Helper functions
async function readMods() {
    try {
        const data = await fs.readFile(DATA_FILE, 'utf8');
        return JSON.parse(data);
    } catch (error) {
        console.error('Error reading mods:', error);
        return [];
    }
}

async function writeMods(mods) {
    try {
        await fs.writeFile(DATA_FILE, JSON.stringify(mods, null, 2));
    } catch (error) {
        console.error('Error writing mods:', error);
    }
}

// Routes

// Get all mods
app.get('/api/mods', async (req, res) => {
    try {
        const mods = await readMods();
        // Return mods without sensitive info
        const publicMods = mods.map(mod => ({
            id: mod.id,
            name: mod.name,
            author: mod.author,
            version: mod.version,
            description: mod.description,
            downloadUrl: `${req.protocol}://${req.get('host')}/api/mods/download/${mod.id}`,
            fileName: mod.originalFileName,
            fileSize: mod.fileSize,
            uploadDate: mod.uploadDate
        }));
        res.json(publicMods);
    } catch (error) {
        res.status(500).json({ error: 'Failed to fetch mods' });
    }
});

// Upload a new mod
app.post('/api/mods/upload', upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }

        const { name, author, version, description } = req.body;

        if (!name || !author || !version) {
            // Delete uploaded file if validation fails
            await fs.unlink(req.file.path);
            return res.status(400).json({ error: 'Name, author, and version are required' });
        }

        const mods = await readMods();
        
        const newMod = {
            id: crypto.randomBytes(16).toString('hex'),
            name: name.trim(),
            author: author.trim(),
            version: version.trim(),
            description: description?.trim() || '',
            originalFileName: req.file.originalname,
            storedFileName: req.file.filename,
            fileSize: req.file.size,
            uploadDate: new Date().toISOString()
        };

        mods.push(newMod);
        await writeMods(mods);

        res.status(201).json({
            message: 'Mod uploaded successfully',
            mod: {
                id: newMod.id,
                name: newMod.name,
                author: newMod.author,
                version: newMod.version
            }
        });
    } catch (error) {
        console.error('Upload error:', error);
        res.status(500).json({ error: 'Failed to upload mod' });
    }
});

// Download a mod
app.get('/api/mods/download/:id', async (req, res) => {
    try {
        const mods = await readMods();
        const mod = mods.find(m => m.id === req.params.id);

        if (!mod) {
            return res.status(404).json({ error: 'Mod not found' });
        }

        const filePath = path.join(UPLOAD_DIR, mod.storedFileName);
        
        try {
            await fs.access(filePath);
            res.download(filePath, mod.originalFileName);
        } catch {
            res.status(404).json({ error: 'Mod file not found' });
        }
    } catch (error) {
        console.error('Download error:', error);
        res.status(500).json({ error: 'Failed to download mod' });
    }
});

// Delete a mod (optional - add authentication in production!)
app.delete('/api/mods/:id', async (req, res) => {
    try {
        const mods = await readMods();
        const modIndex = mods.findIndex(m => m.id === req.params.id);

        if (modIndex === -1) {
            return res.status(404).json({ error: 'Mod not found' });
        }

        const mod = mods[modIndex];
        const filePath = path.join(UPLOAD_DIR, mod.storedFileName);

        // Delete file
        try {
            await fs.unlink(filePath);
        } catch (error) {
            console.error('Error deleting file:', error);
        }

        // Remove from database
        mods.splice(modIndex, 1);
        await writeMods(mods);

        res.json({ message: 'Mod deleted successfully' });
    } catch (error) {
        console.error('Delete error:', error);
        res.status(500).json({ error: 'Failed to delete mod' });
    }
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handling middleware
app.use((error, req, res, next) => {
    console.error('Server error:', error);
    res.status(500).json({ error: error.message || 'Internal server error' });
});

// Start server
initialize().then(() => {
    app.listen(PORT, () => {
        console.log(`🚀 Server running on port ${PORT}`);
        console.log(`📁 Upload directory: ${UPLOAD_DIR}`);
        console.log(`📊 Data file: ${DATA_FILE}`);
    });
});

module.exports = app;