import express from "express";
import mongoose from "mongoose";
import  {createClient} from "redis"

const app = express();
app.use(express.json())

//dbconfig

//redis
 const redisConnect = async()=>{
       try {
            const client = await createClient()
               .on("error", (err) => console.log("Redis Client Error", err))
               .connect();
            return client;   
       } catch (error) {
           console.log(error.message)
       }
 }
let redisClient
redisConnect()
.then((client)=>{
   redisClient = client
   console.log("redis connected successfully")
})
.catch((e)=>console.log("Error in Redis cache connection :"+e.message))  

//mongodb
const MongodbConnect = async () => {
  try {
    await mongoose.connect("mongodb://root:example123@127.0.0.1:27017/?directConnection=true&serverSelectionTimeoutMS=2000&appName=mongosh+2.5.8");
    mongoose.connection.on("error", (e) => {
      throw new Error(e.message);
    });
    console.log(
      `\nMongoDB connected !! DB HOST : ${mongoose.connection.host} `
    );
  } catch (error) {
    console.log("Error occured On DB connection ::", error.message);
    process.exit(1);
  }
};

// model
const postSchema = mongoose.Schema({
  id: String,
  title: {
    type: String,
  },
  body: String,
  tags: [String],
  reactions: {
    liked: {
      type: String,
    },
    disliked: {
      type: String,
    }
  },
  views: Number,
  userId: Number,
});

const Post = mongoose.model("post", postSchema);

// endpoint
const constructKey = (req)=>{

    const baseUrl = req.path.replace(/^\/+|\/+$/g,"").replace(/\//g,':')
    const params = req.query

    const sortedParams = Object.keys(params)
          .sort()
          .map(key=> `${key}=${params[key]}`)
          .join('&')
         
     return sortedParams ? `${baseUrl}:${sortedParams}`:baseUrl
}

app.get("/api/posts",async (req, res) => {

  try {

    const page = req.query?.page ? parseInt(req.query.page) : 1;
    let limit = req.query?.limit ? parseInt(req.query.limit) : 10;
    limit = limit > 50 ? 50 : limit; // limit to 50
    const skip = (page - 1) * limit;

    // get from cache (cache aside strategy)
    const key = constructKey(req);
    console.log(key)
    const cachedPosts  = await redisClient.get(key)
    if(cachedPosts){
        console.log('cache hit')
        res.
        status(200)
        .json(JSON.parse(cachedPosts))
        return
    }
   console.log("cache miss");

    const posts = await Post.find()
    .skip(skip)
    .limit(limit)

    if(posts.length){
       await redisClient.set(key,JSON.stringify(posts),{
          EX:120,
          NX: true
       })
    }

    if (!posts) {
      res.status(200).json({ data: {}, message: "No Post exist" });
    }
    res.status(200).json({ data: posts, message: "post fetched successfully" });

  } catch (error) {
    res.status(500).json({ message: "Error occured while fetching post "+ error.message });
  }
});

app.put("/api/post/:id", async (req, res) => {
    try {
           const {id} = req.params
           const updateData = req.body
           const updatedPost= await Post.findByIdAndUpdate(id,
             {
              $set:updateData
             },
             {new:true}
            );
        if (!updatedPost) {
            return res.status(404).json({
              data:{},
              message: 'Product not found',
            });
        }
    
     // cache data delete on post update on DB
        const listCacheKey = 'api:posts*';
        const keys = await redisClient.keys(listCacheKey)
        if(keys.length >0) {
           await redisClient.del(keys)
        }
       res
       .status(200)
       .json({data:updatedPost,message:"post updated successfully"})
    } catch (error) {
       res.status(500).json({ message: "Error occured while updating posting "+error.message });
    }


});


MongodbConnect().then(() => {
  app.listen(4000, () => {
  console.log("server start listening at 4000");
});
})
.catch((e)=>console.log("Error in DB connection :"+e.message))

