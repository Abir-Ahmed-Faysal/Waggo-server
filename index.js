require("dotenv").config();
const express = require("express");
const app = express();
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
var cors = require("cors");
const port = process.env.PORT || 3000;
app.use(cors());
app.use(express.json());

const admin = require("firebase-admin");

const serviceAccount = require("./firebase_admin_sdk.json");

const uri = `mongodb+srv://${process.env.USER_NAME}:${process.env.USER_KEY}@app.759oy5v.mongodb.net/?retryWrites=true&w=majority&appName=app`;

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
});

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const verifyEmail = (req, res, next) => {
  if (req.decoded.email !== req.query.email) {
    return res.status(403).send({ message: "forbidden access" });
  }
  next();
};

const verifyToken = async (req, res, next) => {
  const headersToken = req.headers?.authorization;
  if (!headersToken || !headersToken.startsWith("Bearer")) {
    return res.status(401).send({ message: "unauthorize access" });
  }
  const token = headersToken.split(" ")[1];
  try {
    const decoded = await admin.auth().verifyIdToken(token);
    req.decoded = decoded;
    next();
  } catch {
    return res.status(401).send({ message: "unauthorize" });
  }
};

async function run() {
  try {
    const database = client.db("waggo");
    const usersCollection = database.collection("users");
    const petsCollection = database.collection("pets");
    const adoptionRequestCollection = database.collection("adoptionRequest");
    const donationCampaignCollection = database.collection("donation");

    app.get("/pets", async (req, res) => {
      const { search = "", category = "", page = 1, limit = 9 } = req.query;

      const query = {
        adopted: false,
      };

      if (search) {
        query.name = { $regex: search, $options: "i" };
      }

      if (category) {
        query.category = { $regex: `^${category}$`, $options: "i" };
      }

      const skip = (parseInt(page) - 1) * parseInt(limit);
      const limitInt = parseInt(limit);

      const totalCount = await petsCollection.countDocuments(query);
      const pets = await petsCollection
        .find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitInt)
        .toArray();

      const hasMore = skip + pets.length < totalCount;

      res.send({
        pets,
        hasMore,
      });
    });

app.get("/pets/:id?", async (req, res) => {
  const { id } = req.params;
  const { email } = req.query; 

  let query = {};
  if (id) {
    query = { _id: new ObjectId(id) };
  } else if (email) {
    query = { email };
  } else {
    return res.status(400).send({ error: "No id or email provided" });
  }

  try {
    const result = await petsCollection.findOne(query);
    res.send(result);
  } catch (error) {
    res.status(500).send({ error: "Internal server error" });
  }
});


     app.get("/donation", async (req, res) => {
      try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 9;
        const skip = (page - 1) * limit;

        const total = await donationCampaignCollection.countDocuments();
        const donations = await donationCampaignCollection
          .find()
          .sort({ createdAt: -1 })
          .skip(skip)
          .limit(limit)
          .toArray();

        const hasMore = skip + donations.length < total;

        res.status(200).json({
          campaigns: donations,
          hasMore,
        });
      } catch (error) {
        console.error("Failed to fetch donation campaigns:", error);
        res.status(500).json({ error: "Internal Server Error" });
      }
    });

    app.get("/donation/:id", async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result=await donationCampaignCollection.findOne(query)
      res.send(result)
    });

    app.post('/pets',async(req,res)=>{
       const data = req.body;
        const result = await petsCollection.insertOne(data);
        

        
        res.send(result);
    })

    app.post("/adoption", async (req, res) => {
      const data = req.body;
      const { petId, userEmail } = req.body;

      try {
        // Check if the same user already applied for the same pet
        const existingRequest = await adoptionRequestCollection.findOne({
          petId,
          userEmail,
        });

        if (existingRequest) {
          return res.status(409).send({
            message:
              "You have already submitted an adoption request for this pet.",
          });
        }

        // Insert new adoption request
        const result = await adoptionRequestCollection.insertOne(data);
        res.send(result);
      } catch (error) {
        console.error("Error inserting adoption request:", error);
        res.status(500).send({ message: "Internal server error." });
      }
    });

   

    // secure data get
    app.get("/my-recipes", verifyToken, verifyEmail, async (req, res) => {
      const query = { "addedBy.email": req.query.email };
      const result = await recipeCollection.find(query).toArray();
      res.send(result);
    });

    app.patch("/recipes/:id", verifyToken, async (req, res) => {
      const id = req.params.id;

      const data = req.body;
      const updateDoc = {
        $set: data,
      };
      const query = { _id: new ObjectId(id) };
      const result = await recipeCollection.updateOne(query, updateDoc);
      res.send(result);
    });

    app.post("/recipes", verifyToken, async (req, res) => {
      const data = req.body;

      const result = await recipeCollection.insertOne(data);
      res.send(result);
    });

    app.post("/purchaseData", verifyToken, async (req, res) => {
      const allData = req.body;
      const result = await purchaseDataCollection.insertOne(allData);
      res.send(result);
    });
    app.get("/purchaseData", verifyToken, verifyEmail, async (req, res) => {
      const email = req.query.email;

      const query = {
        buyerEmail: email,
      };
      const result = await purchaseDataCollection.find(query).toArray();
      res.send(result);
    });

    app.delete("/purchaseData/:id", verifyToken, async (req, res) => {
      const id = req.params.id;

      const query = { _id: new ObjectId(id) };
      const result = await purchaseDataCollection.deleteOne(query);
      res.send(result);
    });

    console.log(
      "Pinged your deployment. You successfully connected to MongoDB!"
    );
  } finally {
    // await client.close();
  }
}
run().catch(console.dir);

app.get("/", (req, res) => {
  res.send("waggo  is running");
});

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`);
});
